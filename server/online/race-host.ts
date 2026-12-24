import settings from "../../config/online.json";
import physics from "../../config/physics.json";
import { packRacer, packTraffic, type Row } from "../../src/online/rows";
import type { OwnNews, ToServer, Tick } from "../../src/online/protocol";
import type { Race } from "../../src/sim/race";
import type { Seat } from "../../src/sim/seat";
import { pointsOf, viewOf, type TimedRun } from "../../src/sim/timed-run";
import type { DriveInput, RaceEvent } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import { InputQueue } from "./input-queue";

type Driving = Extract<ToServer, { type: "drive" }>;
type Place = { seat: Seat; inputs: InputQueue; isReady: boolean; news: RaceEvent[]; send: (tick: Tick) => boolean };
type Options = { runs?: readonly TimedRun[]; onOver: () => void; now?: () => number };

const { ticksPerSecond, ticksPerUpdate, catchUpSeconds, closeM, farShare, afterFinishSeconds } = settings.race;
const { stepSeconds } = physics;
const MOST_STEPS_LATE = Math.round(catchUpSeconds / stepSeconds);
const MS_PER_STEP = stepSeconds * 1000;

export class RaceHost {
  readonly number: number;
  readonly #race: Race;
  readonly #runs: readonly TimedRun[];
  readonly #hasCourse: boolean;
  readonly #places = new Map<number, Place>();
  readonly #now: () => number;
  readonly #onOver: () => void;
  #timer?: ReturnType<typeof setInterval>;
  #step = 0;
  #startedAt = 0;
  #ticks = 0;
  #updates = 0;
  #sinceFinish = 0;

  constructor(number: number, race: Race, { runs = [], onOver, now = () => performance.now() }: Options) {
    this.number = number;
    this.#race = race;
    this.#runs = runs;
    const { isFree, isRush } = race.player.route;
    this.#hasCourse = !isFree && !isRush;
    this.#onOver = onOver;
    this.#now = now;
  }

  get isRunning(): boolean {
    return this.#timer !== undefined;
  }

  get isEveryoneReady(): boolean {
    return [...this.#places.values()].every(({ isReady }) => isReady);
  }

  seat(id: number, seat: number, send: Place["send"]): void {
    const place = { seat: this.#race.seats[seat], inputs: new InputQueue(), isReady: false, news: [], send };
    this.#places.set(id, place);
    this.#update(place);
  }

  ready(id: number): void {
    const place = this.#places.get(id);
    if (place) place.isReady = true;
  }

  leave(id: number): void {
    const place = this.#places.get(id);
    this.#places.delete(id);
    if (place && !this.#hasCourse) this.#race.stopPlayer(place.seat.driver.id);
  }

  drive(id: number, { from, steps, input }: Driving): void {
    this.#places.get(id)?.inputs.push(from, steps, input, this.#step);
  }

  respawn(id: number): void {
    const place = this.#places.get(id);
    if (place) this.#race.respawnPlayer(place.seat.driver.id);
  }

  start(): void {
    if (this.#timer) return;
    this.#startedAt = this.#now();
    this.#timer = setInterval(() => this.advance(), 1000 / ticksPerSecond);
  }

  stop(): void {
    clearInterval(this.#timer);
    this.#timer = undefined;
  }

  advance(): void {
    const due = Math.floor((this.#now() - this.#startedAt) / MS_PER_STEP);
    if (due - this.#step > MOST_STEPS_LATE) this.#startedAt += (due - this.#step - MOST_STEPS_LATE) * MS_PER_STEP;
    for (let steps = Math.min(MOST_STEPS_LATE, due - this.#step); steps > 0; steps--) this.#advanceStep();
    if (++this.#ticks % ticksPerUpdate === 0) this.#updateAll();
  }

  #advanceStep(): void {
    this.#step++;
    const inputs: (DriveInput | undefined)[] = this.#race.seats.map(() => (this.#hasCourse ? undefined : NO_INPUT));
    for (const { seat, isReady, inputs: queue } of this.#places.values()) if (isReady) inputs[seat.driver.id] = queue.take(this.#step);
    this.#race.step(inputs);
    if (this.#race.phase !== "finished") return;
    if (this.#sinceFinish === 0) this.#onOver();
    this.#sinceFinish += stepSeconds;
    if (this.#sinceFinish >= afterFinishSeconds) this.stop();
  }

  #updateAll(): void {
    for (const { news, seat } of this.#places.values()) news.push(...this.#hearFor(seat));
    this.#race.news.clear();
    this.#race.rankRacers();
    this.#runs.forEach((run, id) => run.isOver && this.#race.stopPlayer(id));
    this.#updates++;
    for (const place of this.#places.values()) this.#update(place);
  }

  #hearFor({ driver }: Seat): RaceEvent[] {
    const news = this.#race.news.readFor(driver.id);
    const run = this.#runs[driver.id];
    if (!run) return news;
    const told = run.follow({ time: this.#race.time, player: driver }, news);
    driver.score = pointsOf(run);
    return told;
  }

  #update(place: Place): void {
    const { phase, secondsToGo, time, worldTime, racers } = this.#race;
    const wasSent = place.send({
      race: this.number,
      step: this.#step,
      phase: place.seat.isDone ? "finished" : phase,
      secondsToGo,
      time,
      worldTime,
      spare: place.inputs.spareAt(this.#step),
      own: ownNews(place.seat, this.#runs[place.seat.driver.id]),
      racers: racers.map(packRacer),
      traffic: this.#trafficFor(place.seat),
      events: place.news,
    });
    if (wasSent) place.news = [];
  }

  #trafficFor({ driver: { vehicle } }: Seat): Row[] {
    const isFirst = this.#updates === 0;
    return this.#race.traffic
      .filter(({ id, x, z }) => isFirst || (id + this.#updates) % farShare === 0 || Math.hypot(x - vehicle.x, z - vehicle.z) < closeM)
      .map(packTraffic);
  }
}

function ownNews({ driver, style, cleanRun }: Seat, run?: TimedRun): OwnNews {
  const { score, bestChain, bestChainScore, takedowns, moves, multiplier, points, timeLeft, lastMove } = style;
  return {
    state: driver.vehicle,
    memory: driver.car.memory,
    style: { score, bestChain, bestChainScore, takedowns, moves, multiplier, points, timeLeft, lastMove },
    run: run && viewOf(run),
    cleanRun,
    lapTimes: driver.lapTimes,
    courseAlert: driver.courseAlert,
    isGoingWrongWay: driver.isGoingWrongWay,
  };
}
