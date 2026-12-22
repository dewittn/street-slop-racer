import type { Point } from "../../geo/projection";
import type { ChunkLayout } from "./chunk-layout";

export type StreamedChunk = { steps: (() => void)[]; dispose(): void };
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

  advance(viewer: Point, budgetMs: number): void {
    const endsAt = this.#now() + budgetMs;
    this.#dropFar(viewer);
    for (const chunk of this.#wanted(viewer)) {
      while (chunk.steps.length > 0) {
        chunk.steps.shift()?.();
        if (this.#now() >= endsAt) return;
      }
    }
  }

  fill(viewer: Point): void {
    this.advance(viewer, Infinity);
  }

  dispose(): void {
    for (const chunk of this.#chunks.values()) chunk.dispose();
    this.#chunks.clear();
  }

  *#wanted(viewer: Point): Generator<StreamedChunk> {
    for (const key of this.#layout.keysWithin(viewer, this.#reach.loadM)) {
      const chunk = this.#chunks.get(key) ?? this.#open(key);
      this.#chunks.set(key, chunk);
      yield chunk;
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
