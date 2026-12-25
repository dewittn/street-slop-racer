import settings from "../../config/replay.json";
import type { DamageEvent, RaceEvent, Racer, RaceView, TrafficCar, VehicleState } from "../sim/types";
import { TrafficReel, type TrafficRecord } from "./traffic-reel";

export type FilmedEvent = { at: number; event: RaceEvent };
export type FilmedPoint = { x: number; y: number; z: number };

export const RACER_COLUMNS = [
  "x", "y", "z", "heading", "pitch", "roll", "vx", "vy", "vz", "forwardSpeed", "slipAngle", "steer", "airTime", "slipstream", "driftScore", "sinceRespawn", "place", "lap", "nextGate", "flags",
] as const;
export const COLUMN = Object.fromEntries(RACER_COLUMNS.map((name, i) => [name, i])) as Record<(typeof RACER_COLUMNS)[number], number>;
export const RACER_FLAG = { isGrounded: 1, isDrifting: 2, isBraking: 4, isBoosting: 8, isWrecked: 16, isSounding: 32, isTumbling: 64 } as const;

const RACER_WIDTH = RACER_COLUMNS.length;
const LONGEST_AGO = 1e6;
const { trafficEvery, closeUpM } = settings.film;

type Cast = Pick<Racer, "id" | "name" | "isPlayer" | "carId" | "paint">;
type Extra = Pick<TrafficCar, "kind" | "paint">;
export type FilmRecord = {
  cast: readonly Cast[];
  frameSeconds: number;
  startsAt: number;
  events: FilmedEvent[];
  extras: [number, Extra][];
  racers: Float32Array;
  traffic: TrafficRecord;
  closeUps: TrafficRecord;
};

export class Film {
  readonly cast: readonly Cast[];
  readonly frameSeconds: number;
  readonly events: FilmedEvent[] = [];
  readonly extras = new Map<number, Extra>();
  readonly travelled: Float64Array;
  readonly traffic: TrafficReel;
  readonly closeUps: TrafficReel;
  frames = 0;
  #firstAt = 0;
  readonly #lastFrame: number;
  readonly #racers: Float32Array;

  constructor(race: { racers: readonly Cast[] }, capacity: number, frameSeconds: number, traffic = new TrafficReel(), closeUps = new TrafficReel()) {
    this.cast = race.racers.map(({ id, name, isPlayer, carId, paint }) => ({ id, name, isPlayer, carId, paint }));
    this.frameSeconds = frameSeconds;
    this.travelled = new Float64Array(capacity);
    this.#racers = new Float32Array(capacity * this.cast.length * RACER_WIDTH);
    this.#lastFrame = capacity - 1;
    this.traffic = traffic;
    this.closeUps = closeUps;
  }

  static from({ cast, frameSeconds, startsAt, events, extras, racers, traffic, closeUps }: FilmRecord): Film {
    const frames = racers.length / (cast.length * RACER_WIDTH);
    const film = new Film({ racers: cast }, frames, frameSeconds, TrafficReel.from(traffic), TrafficReel.from(closeUps));
    film.#racers.set(racers);
    film.#firstAt = startsAt;
    film.events.push(...events);
    for (const [id, extra] of extras) film.extras.set(id, extra);
    while (film.frames < frames) film.#advance();
    return film;
  }

  record(): FilmRecord {
    const { cast, frameSeconds, startsAt, events, extras, traffic, closeUps } = this;
    const racers = this.#racers.subarray(0, this.racerRow(this.frames));
    return { cast, frameSeconds, startsAt, events, extras: [...extras], racers, traffic: traffic.record(), closeUps: closeUps.record() };
  }

  get startsAt(): number {
    return this.#firstAt;
  }

  get endsAt(): number {
    return this.#firstAt + Math.max(0, this.frames - 1) * this.frameSeconds;
  }

  get bytes(): number {
    return this.#racers.byteLength + this.traffic.bytes + this.closeUps.bytes + this.travelled.byteLength;
  }

  shoot(race: RaceView): void {
    if (this.frames === 0) this.#firstAt = race.worldTime;
    const frame = this.frames;
    race.racers.forEach((racer, i) => writeRacer(this.#racers, (frame * this.cast.length + i) * RACER_WIDTH, racer));
    this.#shootTraffic(race);
    this.#advance();
  }

  note(at: number, events: readonly RaceEvent[]): void {
    for (const event of events) this.events.push({ at, event });
  }

  positionOf(time: number): number {
    return Math.min(this.frames - 1, Math.max(0, (time - this.#firstAt) / this.frameSeconds));
  }

  timeOf(frame: number): number {
    return this.#firstAt + frame * this.frameSeconds;
  }

  racerRow(frame: number, racer = 0): number {
    return (frame * this.cast.length + racer) * RACER_WIDTH;
  }

  racerValue(frame: number, column: keyof typeof COLUMN, racer = 0): number {
    return this.#racers[this.racerRow(frame, racer) + COLUMN[column]];
  }

  trafficFrameAt(position: number): number {
    return Math.min(this.traffic.frames - 1, Math.floor(position / trafficEvery));
  }

  frameOfTraffic(trafficFrame: number): number {
    return Math.min(this.#lastFrame, trafficFrame * trafficEvery);
  }

  playerHas(frame: number, flag: keyof typeof RACER_FLAG): boolean {
    return (this.racerValue(frame, "flags") & RACER_FLAG[flag]) !== 0;
  }

  isCut(frame: number, racer = 0): boolean {
    return this.racerValue(frame + 1, "sinceRespawn", racer) < this.racerValue(frame, "sinceRespawn", racer);
  }

  eventsBetween(after: number, until: number): RaceEvent[] {
    const found: RaceEvent[] = [];
    for (let i = this.#firstEventAfter(after); i < this.events.length && this.events[i].at <= until; i++) found.push(this.events[i].event);
    return found;
  }

  damageAt(time: number): DamageEvent[] {
    const lasting = new Map<number, DamageEvent[]>();
    for (const { at, event } of this.events) {
      if (at > time) break;
      if (event.type === "damage") lasting.set(event.racerId, [...(lasting.get(event.racerId) ?? []), event]);
      if (event.type === "crash" && event.isWreck) lasting.delete(event.racerId);
    }
    return [...lasting.values()].flat();
  }

  #advance(): void {
    const frame = this.frames++;
    this.travelled[frame] = frame === 0 ? 0 : this.travelled[frame - 1] + this.#stepLength(frame);
  }

  #firstEventAfter(time: number): number {
    let low = 0;
    let high = this.events.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.events[middle].at <= time) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  #stepLength(frame: number): number {
    if (this.isCut(frame - 1)) return 0;
    const moved = (column: "x" | "z") => this.racerValue(frame, column) - this.racerValue(frame - 1, column);
    return Math.hypot(moved("x"), moved("z"));
  }

  #shootTraffic({ traffic, player: { vehicle } }: RaceView): void {
    if (this.frames % trafficEvery === 0 || this.frames === this.#lastFrame) this.traffic.shoot(traffic);
    this.closeUps.shoot(traffic.filter((car) => (car.isWrecked && car.speed > 0) || Math.hypot(car.x - vehicle.x, car.z - vehicle.z) < closeUpM));
    for (const { id, kind, paint } of traffic) if (!this.extras.has(id)) this.extras.set(id, { kind, paint });
  }
}

function writeRacer(out: Float32Array, at: number, racer: Racer): void {
  const { vehicle, driftScore, sinceRespawn, place, lap, nextGate } = racer;
  const { x, y, z, heading, pitch, roll, vx, vy, vz, forwardSpeed, slipAngle, steer, airTime, slipstream } = vehicle;
  const ago = Math.min(LONGEST_AGO, sinceRespawn);
  out.set([x, y, z, heading, pitch, roll, vx, vy, vz, forwardSpeed, slipAngle, steer, airTime, slipstream, driftScore, ago, place, lap, nextGate, flagsOf(racer, vehicle)], at);
}

function flagsOf({ isWrecked, isTumbling }: Racer, vehicle: VehicleState): number {
  let flags = (isWrecked ? RACER_FLAG.isWrecked : 0) | (isTumbling ? RACER_FLAG.isTumbling : 0);
  for (const name of ["isGrounded", "isDrifting", "isBraking", "isBoosting", "isSounding"] as const) if (vehicle[name]) flags |= RACER_FLAG[name];
  return flags;
}

