import { boxOf } from "../../geo/polygon";
import type { City } from "../../world/city";
import type { SurfaceKind } from "../../world/landscape";
import { look } from "./look";

const { builtReachM } = look.terrain;

export class GroundCover {
  readonly #kinds: SurfaceKind[] = [];
  readonly #codes: Uint8Array;
  readonly #isBuilt: Uint8Array;

  constructor({ ground, landscape, buildings }: City) {
    const { heights, shape } = ground.terrain;
    this.#codes = new Uint8Array(heights.length);
    this.#isBuilt = new Uint8Array(heights.length);
    for (const surface of landscape.surfaces) {
      const code = this.#codeFor(surface.kind);
      ground.terrain.forEachVertexInside(surface, (index) => (this.#codes[index] = code));
    }
    const slot = (value: number) => Math.min(shape.cells - 1, Math.max(0, Math.round((value + shape.half) / shape.cellSize)));
    for (const { ring } of buildings) {
      const box = boxOf(ring);
      const [first, last] = [slot(box.minX - builtReachM), slot(box.maxX + builtReachM) + 1];
      for (let row = slot(box.minZ - builtReachM); row <= slot(box.maxZ + builtReachM); row++) {
        this.#isBuilt.fill(1, row * shape.cells + first, row * shape.cells + last);
      }
    }
  }

  kindAt(index: number): SurfaceKind | undefined {
    return this.#kinds[this.#codes[index] - 1];
  }

  isBuiltAt(index: number): boolean {
    return this.#isBuilt[index] > 0;
  }

  #codeFor(kind: SurfaceKind): number {
    if (!this.#kinds.includes(kind)) this.#kinds.push(kind);
    return this.#kinds.indexOf(kind) + 1;
  }
}
