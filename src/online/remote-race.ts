import settings from "../../config/online.json";
import physics from "../../config/physics.json";
import trafficSettings from "../../config/traffic.json";
import { closureWalls } from "../sim/closures";
import { findCar, tuneCar } from "../sim/cars";
import { propLostIn } from "../sim/news";
import type { DriveInput, RaceEvent, Racer, RacePhase, ScoredRaceView, StyleView, TrafficCar } from "../sim/types";
import type { RunView } from "../sim/timed-run";
import type { City } from "../world/city";
import { OtherCar, type Sighting } from "./other-car";
import { OwnCar } from "./own-car";
import { roundInput, type RaceOrder, type Tick, type ToServer } from "./protocol";
import { RaceClock } from "./race-clock";
import { unpackRacer, unpackTraffic, type Row } from "./rows";
import { poseOf, type Pose } from "./slack";

type ShownRacer = { -readonly [Key in keyof Racer]: Racer[Key] };
type StreetCar = { track: OtherCar; shown: TrafficCar };
type Send = (message: ToServer) => void;

const { stepSeconds } = physics;
const FORGET_AFTER_STEPS = Math.round(settings.forgetTrafficSeconds / stepSeconds);

export class RemoteRace implements ScoredRaceView {
  phase: RacePhase = "countdown";
  time = 0;
  worldTime = 0;
  cleanRun = 0;
  style: StyleView;
  readonly run?: RunView;
  readonly racers: ShownRacer[];
  readonly player: ShownRacer;
  readonly traffic: TrafficCar[] = [];
  readonly brokenProps = new Set<number>();
  readonly #order: RaceOrder;
  readonly #send: Send;
  readonly #clock = new RaceClock();
  readonly #own: OwnCar;
  readonly #tracks = new Map<ShownRacer, OtherCar>();
  readonly #street = new Map<number, StreetCar>();
  readonly #inputs = new Map<number, DriveInput>();
  #events: RaceEvent[] = [];
  #latest: Tick;
  #goStep = Infinity;
  #isDriving = false;

  constructor(order: RaceOrder, first: Tick, city: City, send: Send) {
    const { cast, seat, setup, rules, stage } = order;
    this.#order = order;
    this.#send = send;
    this.#latest = first;
    this.style = first.own.style;
    this.run = first.own.run;
    const everyone = cast.map((member) => ({ ...member, isPlayer: member.id === seat, ...unpackRacer(first.racers[member.id]), lapTimes: [], isGoingWrongWay: false }));
    this.player = everyone[seat];
    this.racers = [this.player, ...everyone.filter((racer) => racer !== this.player)];
    const closures = closureWalls(city, new Set(stage.closedEdges));
    this.#own = new OwnCar(tuneCar(findCar(this.player.carId), setup.speed), first.own.state, { city, closures, brokenProps: this.brokenProps, bouncesOffCars: rules.bouncesOffCars });
    this.receive(first);
  }

  get takesDamage(): boolean {
    return this.#order.rules.takesDamage;
  }

  get isRunning(): boolean {
    return this.#clock.isRunning;
  }

  receive(tick: Tick): void {
    if (tick.race !== this.#order.race) return;
    this.#latest = tick;
    this.#clock.sync(tick.step, tick.spare);
    this.#goStep = tick.phase === "countdown" ? tick.step + Math.round(tick.secondsToGo / stepSeconds) : Math.min(this.#goStep, tick.step);
    for (const row of tick.traffic) this.#seeTraffic(tick.step, row);
    this.#forgetTraffic(tick.step);
    for (const racer of this.racers) this.#seeRacer(tick, racer);
    this.#hear(tick.events);
    this.#catchUp(tick);
    Object.assign(this.player, { lapTimes: tick.own.lapTimes, courseAlert: tick.own.courseAlert, isGoingWrongWay: tick.own.isGoingWrongWay });
    this.style = tick.own.style;
    this.cleanRun = tick.own.cleanRun;
    if (this.run) Object.assign(this.run, tick.own.run);
  }

  frame(dt: number, wanted: DriveInput): RaceEvent[] {
    const input = roundInput(wanted);
    const steps = this.#clock.advance(dt);
    const now = this.#clock.step;
    if (steps > 0) this.#send({ type: "drive", race: this.#order.race, from: now - steps + 1, steps, input });
    for (let step = now - steps + 1; step <= now; step++) {
      this.#inputs.set(step, input);
      this.#driveOwn(step, input);
    }
    this.#show(dt);
    const events = this.#events;
    this.#events = [];
    return events;
  }

  respawn(): void {
    this.#send({ type: "respawn" });
  }

  #driveOwn(step: number, input: DriveInput): void {
    if (this.#isDriving && step > this.#goStep) this.#own.drive(input, this.#nearby(), step);
  }

  *#nearby(): Iterable<OtherCar> {
    for (const [racer, track] of this.#tracks) if (racer !== this.player) yield track;
    for (const { track } of this.#street.values()) yield track;
  }

  #seeRacer({ step, racers }: Tick, racer: ShownRacer): void {
    const { vehicle, ...news } = unpackRacer(racers[racer.id]);
    if (vehicle.isSounding && !racer.vehicle.isSounding) this.#hearHonk(racer);
    const known = this.#tracks.get(racer);
    if (known) known.see(step, vehicle, news.isTumbling);
    else this.#tracks.set(racer, new OtherCar(findCar(racer.carId).massKg, step, vehicle));
    Object.assign(racer.vehicle, vehicle, poseOf(racer.vehicle));
    Object.assign(racer, news);
  }

  #seeTraffic(step: number, row: Row): void {
    const seen = unpackTraffic(row);
    const known = this.#street.get(seen.id);
    const motion = (seen.isWrecked && known?.track.velocitySince(step, seen)) || alongLane(seen);
    const sighting = { ...poseOf(seen), ...motion, yawRate: 0 };
    if (!known) {
      this.#street.set(seen.id, { track: new OtherCar(trafficSettings.kinds[seen.kind].massKg, step, sighting), shown: seen });
      return;
    }
    known.track.see(step, sighting, seen.isWrecked);
    Object.assign(known.shown, seen, poseOf(known.shown));
  }

  #catchUp({ step, own, phase }: Tick): void {
    const now = this.#clock.step;
    this.#isDriving = phase !== "finished" && !this.player.isWrecked && this.player.finishTime === undefined;
    this.#own.recall(own.state, own.memory);
    for (const known of this.#inputs.keys()) if (known <= step) this.#inputs.delete(known);
    for (let next = step + 1; next <= now; next++) {
      const input = this.#inputs.get(next);
      if (input) this.#driveOwn(next, input);
    }
    this.#own.keepShowing(this.player.vehicle);
    for (const [racer, track] of this.#tracks) keepShowing(track, now, racer.vehicle);
    for (const { track, shown } of this.#street.values()) keepShowing(track, now, shown);
  }

  #hearHonk({ id, vehicle: { x, z } }: ShownRacer): void {
    const { vehicle } = this.player;
    const isPerson = id !== this.player.id && this.#order.cast[id].horn !== undefined;
    if (isPerson && Math.hypot(x - vehicle.x, z - vehicle.z) < settings.honkHeardM) this.#hear([{ type: "horn", racerId: id }]);
  }

  #hear(events: readonly RaceEvent[]): void {
    for (const event of events) {
      const propId = propLostIn(event);
      if (propId !== undefined) this.brokenProps.add(propId);
    }
    this.#events = [...this.#events, ...events].slice(-settings.mostEventsPerFrame);
  }

  #forgetTraffic(step: number): void {
    for (const [id, { track }] of this.#street) if (step - track.seenAt > FORGET_AFTER_STEPS) this.#street.delete(id);
  }

  #show(dt: number): void {
    const now = this.#clock.step;
    const { step, time, worldTime, phase } = this.#latest;
    const ahead = (now - step) * stepSeconds;
    this.worldTime = worldTime + ahead;
    this.time = phase === "racing" ? time + ahead : phase === "countdown" ? Math.max(0, now - this.#goStep) * stepSeconds : time;
    this.phase = phase === "countdown" && now > this.#goStep ? "racing" : phase;
    Object.assign(this.player.vehicle, { ...this.#own.state, ...poseOf(this.player.vehicle) });
    for (const [racer, track] of this.#tracks) showTrack(track, now, racer.vehicle, dt);
    if (this.#isDriving) this.#own.show(this.player.vehicle, dt);
    this.traffic.length = 0;
    for (const { track, shown } of this.#street.values()) {
      showTrack(track, now, shown, dt);
      this.traffic.push(shown);
    }
  }
}

function alongLane({ heading, pitch, speed }: TrafficCar): Pick<Sighting, "vx" | "vy" | "vz"> {
  return { vx: Math.sin(heading) * speed, vy: Math.sin(pitch) * speed, vz: -Math.cos(heading) * speed };
}

function keepShowing(track: OtherCar, now: number, shown: Pose): void {
  track.advanceTo(now);
  track.keepShowing(shown);
}

function showTrack(track: OtherCar, now: number, shown: Pose, dt: number): void {
  track.advanceTo(now);
  track.show(shown, dt);
}
