import type { RaceEvent, Racer, RaceView, TrafficCar, VehicleState } from "../sim/types";

export type FilmedEvent = { at: number; event: RaceEvent };
export type FilmedPoint = { x: number; y: number; z: number };

export const RACER_COLUMNS = [
  "x", "y", "z", "heading", "pitch", "roll", "vx", "vy", "vz", "forwardSpeed", "slipAngle", "steer", "airTime", "slipstream", "driftScore", "sinceRespawn", "place", "lap", "nextGate", "flags",
] as const;
export const TRAFFIC_COLUMNS = ["id", "x", "y", "z", "heading", "pitch", "roll", "speed", "flags"] as const;
export const COLUMN = Object.fromEntries(RACER_COLUMNS.map((name, i) => [name, i])) as Record<(typeof RACER_COLUMNS)[number], number>;
export const TRAFFIC_COLUMN = Object.fromEntries(TRAFFIC_COLUMNS.map((name, i) => [name, i])) as Record<(typeof TRAFFIC_COLUMNS)[number], number>;
export const RACER_FLAG = { isGrounded: 1, isDrifting: 2, isBraking: 4, isBoosting: 8, isWrecked: 16 } as const;
export const TRAFFIC_FLAG = { isBraking: 1, isWrecked: 2 } as const;

const RACER_WIDTH = RACER_COLUMNS.length;
const TRAFFIC_WIDTH = TRAFFIC_COLUMNS.length;
const LONGEST_AGO = 1e6;
const FIRST_TRAFFIC_ROWS = 4096;

type Cast = Pick<Racer, "id" | "name" | "isPlayer" | "carId" | "paint">;
type Extra = Pick<TrafficCar, "kind" | "paint">;

export class Film {
  readonly cast: readonly Cast[];
  readonly frameSeconds: number;
  readonly events: FilmedEvent[] = [];
  readonly extras = new Map<number, Extra>();
  readonly travelled: Float64Array;
  frames = 0;
  #firstAt = 0;
  readonly #racers: Float32Array;
  readonly #trafficStarts: Uint32Array;
  #traffic = new Float32Array(FIRST_TRAFFIC_ROWS * TRAFFIC_WIDTH);
  #trafficRows = 0;

  constructor(race: RaceView, capacity: number, frameSeconds: number) {
    this.cast = race.racers.map(({ id, name, isPlayer, carId, paint }) => ({ id, name, isPlayer, carId, paint }));
    this.frameSeconds = frameSeconds;
    this.travelled = new Float64Array(capacity);
    this.#racers = new Float32Array(capacity * this.cast.length * RACER_WIDTH);
    this.#trafficStarts = new Uint32Array(capacity + 1);
  }

  get startsAt(): number {
    return this.#firstAt;
  }

  get endsAt(): number {
    return this.#firstAt + Math.max(0, this.frames - 1) * this.frameSeconds;
  }

  get bytes(): number {
    return this.#racers.byteLength + this.#traffic.byteLength + this.#trafficStarts.byteLength + this.travelled.byteLength;
  }

  shoot(race: RaceView): void {
    if (this.frames === 0) this.#firstAt = race.worldTime;
    const frame = this.frames;
    race.racers.forEach((racer, i) => writeRacer(this.#racers, (frame * this.cast.length + i) * RACER_WIDTH, racer));
    this.#shootTraffic(race.traffic);
    this.frames++;
    this.#trafficStarts[this.frames] = this.#trafficRows;
    this.travelled[frame] = frame === 0 ? 0 : this.travelled[frame - 1] + this.#stepLength(frame);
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

  trafficCount(frame: number): number {
    return this.#trafficStarts[frame + 1] - this.#trafficStarts[frame];
  }

  trafficValue(frame: number, index: number, column: keyof typeof TRAFFIC_COLUMN): number {
    return this.#traffic[(this.#trafficStarts[frame] + index) * TRAFFIC_WIDTH + TRAFFIC_COLUMN[column]];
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

  #shootTraffic(traffic: readonly TrafficCar[]): void {
    const needed = (this.#trafficRows + traffic.length) * TRAFFIC_WIDTH;
    if (needed > this.#traffic.length) {
      const larger = new Float32Array(Math.max(needed, this.#traffic.length * 2));
      larger.set(this.#traffic);
      this.#traffic = larger;
    }
    for (const car of traffic) {
      if (!this.extras.has(car.id)) this.extras.set(car.id, { kind: car.kind, paint: car.paint });
      const flags = (car.isBraking ? TRAFFIC_FLAG.isBraking : 0) | (car.isWrecked ? TRAFFIC_FLAG.isWrecked : 0);
      const { id, x, y, z, heading, pitch, roll, speed } = car;
      this.#traffic.set([id, x, y, z, heading, pitch, roll, speed, flags], this.#trafficRows++ * TRAFFIC_WIDTH);
    }
  }
}

function writeRacer(out: Float32Array, at: number, racer: Racer): void {
  const { vehicle, driftScore, sinceRespawn, place, lap, nextGate } = racer;
  const { x, y, z, heading, pitch, roll, vx, vy, vz, forwardSpeed, slipAngle, steer, airTime, slipstream } = vehicle;
  const ago = Math.min(LONGEST_AGO, sinceRespawn);
  out.set([x, y, z, heading, pitch, roll, vx, vy, vz, forwardSpeed, slipAngle, steer, airTime, slipstream, driftScore, ago, place, lap, nextGate, flagsOf(racer, vehicle)], at);
}

function flagsOf({ isWrecked }: Racer, vehicle: VehicleState): number {
  let flags = isWrecked ? RACER_FLAG.isWrecked : 0;
  for (const name of ["isGrounded", "isDrifting", "isBraking", "isBoosting"] as const) if (vehicle[name]) flags |= RACER_FLAG[name];
  return flags;
}

