import type { DeckGraph } from "./deck-graph";

export class DeckBlend {
  readonly #starts: Int32Array;
  readonly #sources: Int32Array;
  readonly #shares: Float64Array;
  readonly #own: Float64Array;

  constructor({ count, links, pulls, sag, hold }: DeckGraph, resting: Float64Array) {
    const sources: number[] = [];
    const shares: number[] = [];
    this.#starts = new Int32Array(count + 1);
    this.#own = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const metresAround = links[i].reduce((total, { metres }) => total + metres, 0);
      const all = hold[i] + links[i].reduce((total, { metres }) => total + 1 / metres, 0) + pulls[i].reduce((total, { weight }) => total + weight, 0);
      const add = (source: number, weight: number) => {
        sources.push(source);
        shares.push(weight / all);
      };
      for (const { to, metres } of links[i]) add(to, 1 / metres);
      for (const { p, q, fromP, fromQ } of pulls[i]) {
        add(p, fromP);
        add(q, fromQ);
      }
      this.#own[i] = (hold[i] * resting[i] - (sag[i] * metresAround) / 2) / all;
      this.#starts[i + 1] = sources.length;
    }
    this.#sources = Int32Array.from(sources);
    this.#shares = Float64Array.from(shares);
  }

  restingHeight(heights: Float64Array, index: number): number {
    let height = this.#own[index];
    for (let i = this.#starts[index]; i < this.#starts[index + 1]; i++) height += heights[this.#sources[i]] * this.#shares[i];
    return height;
  }
}
