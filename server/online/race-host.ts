import settings from "../../config/online.json";
import physics from "../../config/physics.json";
import { packRacer, packTraffic, type Row } from "../../src/online/rows";
import type { OwnNews, ToServer, Tick } from "../../src/online/protocol";
import type { Race } from "../../src/sim/race";
import type { Seat } from "../../src/sim/seat";
import type { DriveInput, RaceEvent } from "../../src/sim/types";
import { InputQueue } from "./input-queue";

type Driving = Extract<ToServer, { type: "drive" }>;
type Place = { seat: Seat; inputs: InputQueue; isReady: boolean; news: RaceEvent[]; send: (tick: Tick) => boolean };

const { ticksPerSecond, ticksPerUpdate, catchUpSeconds, closeM, farShare, afterFinishSeconds } = settings.race;
const { stepSeconds } = physics;
const MOST_STEPS_LATE = Math.round(catchUpSeconds / stepSeconds);
const MS_PER_STEP = stepSeconds * 1000;

export class RaceHost {
  readonly number: number;
  readonly #race: Race;
  readonly #places = new Map<number, Place>();
  readonly #now: () => number;
  readonly #onOver: () => void;
  #timer?: ReturnType<typeof setInterval>;
  #step = 0;
  #startedAt = 0;
  #ticks = 0;
  #updates = 0;
  #sinceFinish = 0;

  constructor(number: number, race: Race, onOver: () => void, now: () => number = () => performance.now()) {
    this.number = number;
    this.#race = race;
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
    this.#places.delete(id);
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
    const inputs: (DriveInput | undefined)[] = this.#race.seats.map(() => undefined);
    for (const { seat, isReady, inputs: queue } of this.#places.values()) if (isReady) inputs[seat.driver.id] = queue.take(this.#step);
    this.#race.step(inputs);
    if (this.#race.phase !== "finished") return;
    if (this.#sinceFinish === 0) this.#onOver();
    this.#sinceFinish += stepSeconds;
    if (this.#sinceFinish >= afterFinishSeconds) this.stop();
  }

  #updateAll(): void {
    this.#race.rankRacers();
    for (const { news, seat } of this.#places.values()) news.push(...this.#race.news.readFor(seat.driver.id));
    this.#race.news.clear();
    this.#updates++;
    for (const place of this.#places.values()) this.#update(place);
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
      own: ownNews(place.seat),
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

function ownNews({ driver, style, cleanRun }: Seat): OwnNews {
  const { score, bestChain, bestChainScore, takedowns, moves, multiplier, points, timeLeft, lastMove } = style;
  return {
    state: driver.vehicle,
    memory: driver.car.memory,
    style: { score, bestChain, bestChainScore, takedowns, moves, multiplier, points, timeLeft, lastMove },
    cleanRun,
    lapTimes: driver.lapTimes,
    courseAlert: driver.courseAlert,
    isGoingWrongWay: driver.isGoingWrongWay,
  };
}
