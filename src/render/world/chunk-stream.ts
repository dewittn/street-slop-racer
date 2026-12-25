import type { Point } from "../../geo/projection";
import type { ChunkLayout } from "./chunk-layout";

export type ChunkLayer = { reachM: number; steps: (() => void)[] };
export type StreamedChunk = { layers: readonly ChunkLayer[]; dispose(): void };
export type StreamReach = { loadM: number; keepM: number };

export class ChunkStream {
  readonly #layout: ChunkLayout;
  readonly #reach: StreamReach;
  readonly #open: (key: number) => StreamedChunk;
  readonly #now: () => number;
  readonly #chunks = new Map<number, StreamedChunk>();

  constructor(layout: ChunkLayout, reach: StreamReach, open: (key: number) => StreamedChunk, now = () => performance.now()) {
    this.#layout = layout;
    this.#reach = reach;
    this.#open = open;
    this.#now = now;
  }

  get openKeys(): number[] {
    return [...this.#chunks.keys()];
  }

  advance(viewer: Point, budgetMs: number): boolean {
    const endsAt = this.#now() + budgetMs;
    this.#dropFar(viewer);
    for (const steps of this.#wanted(viewer)) {
      while (steps.length > 0) {
        steps.shift()?.();
        if (this.#now() >= endsAt) return false;
      }
    }
    return true;
  }

  fill(viewer: Point): void {
    this.advance(viewer, Infinity);
  }

  dispose(): void {
    for (const chunk of this.#chunks.values()) chunk.dispose();
    this.#chunks.clear();
  }

  *#wanted(viewer: Point): Generator<(() => void)[]> {
    for (const key of this.#layout.keysWithin(viewer, this.#reach.loadM)) {
      const chunk = this.#chunks.get(key) ?? this.#open(key);
      this.#chunks.set(key, chunk);
      const gap = this.#layout.gapTo(key, viewer);
      for (const { reachM, steps } of chunk.layers) if (gap <= reachM) yield steps;
    }
  }

  #dropFar(viewer: Point): void {
    const kept = new Set(this.#layout.keysWithin(viewer, this.#reach.keepM));
    for (const [key, chunk] of this.#chunks) {
      if (kept.has(key)) continue;
      chunk.dispose();
      this.#chunks.delete(key);
    }
  }
}
