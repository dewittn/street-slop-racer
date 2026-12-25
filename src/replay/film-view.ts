import { propLostIn } from "../sim/news";
import type { RaceEvent, Racer, RacePhase, RaceView, TrafficCar, VehicleState } from "../sim/types";
import { RACER_FLAG, type Film } from "./film";
import { TRAFFIC_FLAG, type TrafficReel } from "./traffic-reel";

type Shot = { reel: TrafficReel; from: number; to: number; share: number };
type ScreenRacer = { -readonly [K in keyof Racer]: Racer[K] };

const LERPED = ["x", "y", "z", "vx", "vy", "vz", "forwardSpeed", "slipAngle", "steer", "airTime", "slipstream"] as const;
const TURNED = ["heading", "pitch", "roll"] as const;
const TRAFFIC_LERPED = ["x", "y", "z", "speed"] as const;
const FULL_TURN = Math.PI * 2;
const TRAFFIC_TELEPORT_M = 12;

export class FilmView implements RaceView {
  phase: RacePhase = "countdown";
  time = 0;
  worldTime = 0;
  readonly racers: ScreenRacer[];
  readonly traffic: TrafficCar[] = [];
  readonly brokenProps = new Set<number>();
  readonly #film: Film;
  readonly #pool: TrafficCar[] = [];
  readonly #goAt: number;
  readonly #finishes = new Map<number, number>();
  readonly #breaks: { at: number; propId: number }[] = [];

  constructor(film: Film) {
    this.#film = film;
    this.racers = film.cast.map((cast) => ({ ...cast, ...restingState(), vehicle: restingVehicle() }));
    this.#goAt = film.events.find(({ event }) => event.type === "go")?.at ?? film.startsAt;
    for (const { at, event } of film.events) {
      if (event.type === "finish") this.#finishes.set(event.racerId, event.seconds);
      const propId = propLostIn(event);
      if (propId !== undefined) this.#breaks.push({ at, propId });
    }
    this.show(film.startsAt);
  }

  get player(): ScreenRacer {
    return this.racers[0];
  }

  advanceTo(time: number): RaceEvent[] {
    const from = this.worldTime;
    this.show(time);
    return this.#film.eventsBetween(from, this.worldTime);
  }

  show(time: number): void {
    const film = this.#film;
    this.worldTime = Math.min(film.endsAt, Math.max(film.startsAt, time));
    this.time = Math.max(0, this.worldTime - this.#goAt);
    const position = film.positionOf(this.worldTime);
    const frame = Math.max(0, Math.min(film.frames - 2, Math.floor(position)));
    const share = Math.min(1, position - frame);
    this.racers.forEach((racer, i) => this.#showRacer(racer, i, frame, share));
    this.#showTraffic(frame, share);
    this.#showProps();
    const finishedAt = this.#finishes.get(0) ?? Infinity;
    this.phase = this.time <= 0 ? "countdown" : this.time < finishedAt ? "racing" : "finished";
  }

  #showRacer(racer: ScreenRacer, index: number, frame: number, wanted: number): void {
    const film = this.#film;
    const share = film.isCut(frame, index) ? Math.floor(wanted) : wanted;
    const near = share < 0.5 ? frame : frame + 1;
    const { vehicle } = racer;
    for (const name of LERPED) vehicle[name] = mix(film.racerValue(frame, name, index), film.racerValue(frame + 1, name, index), share);
    for (const name of TURNED) vehicle[name] = mixAngle(film.racerValue(frame, name, index), film.racerValue(frame + 1, name, index), share);
    const flags = film.racerValue(near, "flags", index);
    vehicle.isGrounded = (flags & RACER_FLAG.isGrounded) !== 0;
    vehicle.isDrifting = (flags & RACER_FLAG.isDrifting) !== 0;
    vehicle.isBraking = (flags & RACER_FLAG.isBraking) !== 0;
    vehicle.isBoosting = (flags & RACER_FLAG.isBoosting) !== 0;
    vehicle.isSounding = (flags & RACER_FLAG.isSounding) !== 0;
    racer.isWrecked = (flags & RACER_FLAG.isWrecked) !== 0;
    racer.isTumbling = (flags & RACER_FLAG.isTumbling) !== 0;
    racer.driftScore = film.racerValue(near, "driftScore", index);
    racer.sinceRespawn = film.racerValue(near, "sinceRespawn", index);
    racer.place = film.racerValue(near, "place", index);
    racer.lap = film.racerValue(near, "lap", index);
    racer.nextGate = film.racerValue(near, "nextGate", index);
    const finish = this.#finishes.get(racer.id);
    racer.finishTime = finish !== undefined && this.time >= finish ? finish : undefined;
  }

  #showTraffic(frame: number, share: number): void {
    const film = this.#film;
    const from = film.trafficFrameAt(frame);
    const [start, end] = [film.frameOfTraffic(from), film.frameOfTraffic(from + 1)];
    const wide = { reel: film.traffic, from, to: from + 1, share: end > start ? (frame + share - start) / (end - start) : 0 };
    const close = { reel: film.closeUps, from: frame, to: frame + 1, share };
    this.traffic.length = film.traffic.count(from);
    let next = 0;
    for (let i = 0; i < this.traffic.length; i++) {
      const car = (this.#pool[i] ??= parkedCar());
      this.traffic[i] = car;
      car.id = film.traffic.value(from, i, "id");
      Object.assign(car, film.extras.get(car.id));
      const later = film.traffic.find(from + 1, car.id, next);
      next = later ?? next;
      const [first, second] = [film.closeUps.find(frame, car.id), film.closeUps.find(frame + 1, car.id)];
      if (first !== undefined && second !== undefined) showCar(car, close, first, second);
      else showCar(car, wide, i, later);
    }
  }

  #showProps(): void {
    for (const { at, propId } of this.#breaks) {
      if (at <= this.worldTime) this.brokenProps.add(propId);
      else this.brokenProps.delete(propId);
    }
  }
}

function showCar(car: TrafficCar, { reel, from, to, share }: Shot, index: number, later: number | undefined): void {
  const flags = reel.value(from, index, "flags");
  car.isBraking = (flags & TRAFFIC_FLAG.isBraking) !== 0;
  car.isWrecked = (flags & TRAFFIC_FLAG.isWrecked) !== 0;
  const isSame = later !== undefined && Math.abs(reel.value(to, later, "x") - reel.value(from, index, "x")) < TRAFFIC_TELEPORT_M;
  const end = isSame ? { frame: to, index: later } : { frame: from, index };
  for (const name of TRAFFIC_LERPED) car[name] = mix(reel.value(from, index, name), reel.value(end.frame, end.index, name), share);
  for (const name of TURNED) car[name] = mixAngle(reel.value(from, index, name), reel.value(end.frame, end.index, name), share);
}

function mix(from: number, to: number, share: number): number {
  return from + (to - from) * share;
}

function mixAngle(from: number, to: number, share: number): number {
  const turn = to - from;
  return from + (turn - FULL_TURN * Math.round(turn / FULL_TURN)) * share;
}

function restingState(): Omit<Racer, "id" | "name" | "isPlayer" | "carId" | "paint" | "vehicle"> {
  return {
    travelled: 0, distanceLeft: 0, nextGate: 1, lap: 1, place: 1, score: 0, lapTimes: [], isGoingWrongWay: false, isWrecked: false, isTumbling: false, sinceRespawn: Infinity, driftScore: 0,
  };
}

function restingVehicle(): VehicleState {
  return {
    x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, vx: 0, vy: 0, vz: 0, yawRate: 0, forwardSpeed: 0, slipAngle: 0, steer: 0,
    isGrounded: true, isDrifting: false, isBraking: false, isBoosting: false, isSounding: false, boostCharge: 0, damage: 0, airTime: 0, slipstream: 0,
  };
}

function parkedCar(): TrafficCar {
  return { id: 0, kind: "sedan", paint: "", x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, speed: 0, isBraking: false, isWrecked: false };
}
