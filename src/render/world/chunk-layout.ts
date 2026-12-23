import type { Box } from "../../geo/polygon";
import type { Point } from "../../geo/projection";
import { look } from "./look";

export class ChunkLayout {
  readonly #half: number;
  readonly #perSide: number;
  readonly #size: number;

  constructor(half: number) {
    this.#half = half;
    this.#perSide = Math.max(1, Math.round((half * 2) / look.chunkM));
    this.#size = (half * 2) / this.#perSide;
  }

  get borders(): number[] {
    return Array.from({ length: this.#perSide + 1 }, (_, i) => i * this.#size - this.#half);
  }

  keyAt({ x, z }: Point): number {
    return this.#slot(z) * this.#perSide + this.#slot(x);
  }

  boxOf(key: number): Box {
    const minX = (key % this.#perSide) * this.#size - this.#half;
    const minZ = Math.floor(key / this.#perSide) * this.#size - this.#half;
    return { minX, maxX: minX + this.#size, minZ, maxZ: minZ + this.#size };
  }

  keysWithin({ x, z }: Point, reach: number): number[] {
    const found: { key: number; gap: number }[] = [];
    for (let row = this.#slot(z - reach); row <= this.#slot(z + reach); row++) {
      for (let column = this.#slot(x - reach); column <= this.#slot(x + reach); column++) {
        const key = row * this.#perSide + column;
        const gap = this.gapTo(key, { x, z });
        if (gap <= reach) found.push({ key, gap });
      }
    }
    return found.sort((a, b) => a.gap - b.gap).map(({ key }) => key);
  }

  gapTo(key: number, { x, z }: Point): number {
    const { minX, maxX, minZ, maxZ } = this.boxOf(key);
    return Math.hypot(Math.max(0, minX - x, x - maxX), Math.max(0, minZ - z, z - maxZ));
  }

  #slot(value: number): number {
    const slot = Math.floor((value + this.#half) / this.#size);
    return Math.min(this.#perSide - 1, Math.max(0, slot));
  }
}

export class ChunkGroups<T> {
  readonly #groups = new Map<number, T[]>();

  constructor(layout: ChunkLayout, items: Iterable<T>, placeOf: (item: T) => Point) {
    for (const item of items) {
      const key = layout.keyAt(placeOf(item));
      const group = this.#groups.get(key);
      if (group) group.push(item);
      else this.#groups.set(key, [item]);
    }
  }

  at(key: number): readonly T[] {
    return this.#groups.get(key) ?? [];
  }
}
