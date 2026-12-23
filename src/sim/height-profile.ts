import type { Polyline } from "../geo/polyline";
import type { Ground } from "../world/ground";

const STEP_M = 2.5;

export class HeightProfile {
  readonly #track: Polyline;
  readonly #heights: Float64Array;

  constructor(track: Polyline) {
    this.#track = track;
    this.#heights = new Float64Array(Math.ceil(track.length / STEP_M) + 1).fill(NaN);
  }

  at(s: number, ground: Ground, nearY: number): number {
    const place = Math.min(Math.max(s, 0), this.#track.length) / STEP_M;
    const index = Math.min(Math.floor(place), Math.max(0, this.#heights.length - 2));
    const from = this.#sample(index, ground, nearY);
    const to = this.#sample(Math.min(index + 1, this.#heights.length - 1), ground, nearY);
    return from + (to - from) * (place - index);
  }

  #sample(index: number, ground: Ground, nearY: number): number {
    const known = this.#heights[index];
    if (!Number.isNaN(known)) return known;
    const { x, z } = this.#track.at(index * STEP_M);
    return (this.#heights[index] = ground.heightAt(x, z, nearY));
  }
}
