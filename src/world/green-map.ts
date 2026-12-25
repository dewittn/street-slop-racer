import settings from "../../config/scenery.json";
import type { Terrain } from "./terrain";

type GreenSources = {
  greenness: Uint8Array;
  terrain: Terrain;
  isPlanted: (index: number) => boolean;
  isBuilt: (index: number) => boolean;
};

const { leastSpread, leastSamples, greenRank, bareBelow, lushAbove } = settings.greenness;
const MOST = 255;
const MIDDLE_RANK = 0.5;
const FILL_PASSES = 3;

export class GreenMap {
  readonly #shares: Uint8Array;

  private constructor(shares: Uint8Array) {
    this.#shares = shares;
  }

  static from({ greenness, terrain, isPlanted, isBuilt }: GreenSources): GreenMap | undefined {
    if (greenness.length !== terrain.heights.length) return undefined;
    const [streets, planted, all] = [new Tally(), new Tally(), new Tally()];
    greenness.forEach((value, index) => {
      if (value === 0) return;
      all.add(value);
      if (terrain.roadBed[index] > 0) streets.add(value);
      else if (isPlanted(index)) planted.add(value);
    });
    if (streets.total < leastSamples) return undefined;
    const paved = streets.valueAt(MIDDLE_RANK);
    const green = planted.total < leastSamples ? all.valueAt(greenRank) : Math.max(planted.valueAt(MIDDLE_RANK), all.valueAt(MIDDLE_RANK));
    if (green - paved < leastSpread) return undefined;
    const [bare, lush] = [paved + (green - paved) * bareBelow, paved + (green - paved) * lushAbove];
    const shares = greenness.map((value) => Math.round(Math.min(1, Math.max(0, (value - bare) / (lush - bare))) * MOST));
    fillUnder(shares, terrain.shape.cells, (index) => greenness[index] === 0 || isBuilt(index));
    return new GreenMap(shares);
  }

  shareAt(index: number): number {
    return this.#shares[index] / MOST;
  }
}

class Tally {
  total = 0;
  readonly #counts = new Uint32Array(MOST + 1);

  add(value: number): void {
    this.#counts[value]++;
    this.total++;
  }

  valueAt(rank: number): number {
    let left = this.total * rank;
    return this.#counts.findIndex((count) => (left -= count) <= 0);
  }
}

function fillUnder(shares: Uint8Array, cells: number, isHidden: (index: number) => boolean): void {
  const isOpen = new Uint8Array(shares.length);
  let hidden: number[] = [];
  for (let index = 0; index < shares.length; index++) {
    if (isHidden(index)) hidden.push(index);
    else isOpen[index] = 1;
  }
  for (let pass = 0; pass < FILL_PASSES; pass++) {
    const filled = hidden.filter((index) => {
      let [total, count] = [0, 0];
      for (const near of [index - 1, index + 1, index - cells, index + cells]) {
        if (isOpen[near] !== 1) continue;
        total += shares[near];
        count++;
      }
      if (count > 0) shares[index] = total / count;
      return count > 0;
    });
    for (const index of filled) isOpen[index] = 1;
    hidden = hidden.filter((index) => isOpen[index] === 0);
  }
}
