import type { TrafficCar } from "../sim/types";

export const TRAFFIC_COLUMNS = ["id", "x", "y", "z", "heading", "pitch", "roll", "speed", "flags"] as const;
export const TRAFFIC_FLAG = { isBraking: 1, isWrecked: 2 } as const;

export type TrafficRecord = { starts: number[]; values: Float32Array };
type Column = (typeof TRAFFIC_COLUMNS)[number];

const COLUMN = Object.fromEntries(TRAFFIC_COLUMNS.map((name, i) => [name, i])) as Record<Column, number>;
const WIDTH = TRAFFIC_COLUMNS.length;
const FIRST_ROWS = 4096;
const GROWTH = 1.5;

export class TrafficReel {
  #starts: number[] = [0];
  #values: Float32Array = new Float32Array(FIRST_ROWS * WIDTH);
  #rows = 0;

  static from({ starts, values }: TrafficRecord): TrafficReel {
    const reel = new TrafficReel();
    reel.#starts = starts;
    reel.#values = values;
    reel.#rows = starts[starts.length - 1];
    return reel;
  }

  record(): TrafficRecord {
    return { starts: this.#starts, values: this.#values.subarray(0, this.#rows * WIDTH) };
  }

  get frames(): number {
    return this.#starts.length - 1;
  }

  get bytes(): number {
    return this.#rows * WIDTH * Float32Array.BYTES_PER_ELEMENT;
  }

  shoot(cars: readonly TrafficCar[]): void {
    this.#makeRoom(cars.length);
    for (const car of cars) {
      const flags = (car.isBraking ? TRAFFIC_FLAG.isBraking : 0) | (car.isWrecked ? TRAFFIC_FLAG.isWrecked : 0);
      const { id, x, y, z, heading, pitch, roll, speed } = car;
      this.#values.set([id, x, y, z, heading, pitch, roll, speed, flags], this.#rows++ * WIDTH);
    }
    this.#starts.push(this.#rows);
  }

  count(frame: number): number {
    return frame < this.frames ? this.#starts[frame + 1] - this.#starts[frame] : 0;
  }

  value(frame: number, index: number, column: Column): number {
    return this.#values[(this.#starts[frame] + index) * WIDTH + COLUMN[column]];
  }

  find(frame: number, id: number, from = 0): number | undefined {
    const count = this.count(frame);
    for (let i = from; i < count; i++) if (this.value(frame, i, "id") === id) return i;
    return undefined;
  }

  #makeRoom(more: number): void {
    const needed = (this.#rows + more) * WIDTH;
    if (needed <= this.#values.length) return;
    const larger = new Float32Array(Math.max(needed, Math.ceil(this.#values.length * GROWTH)));
    larger.set(this.#values);
    this.#values = larger;
  }
}
