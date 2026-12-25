import type { Point } from "../geo/projection";

export type SurveyedTree = Point & { heightM: number; crownM: number };

const PLACE_STEP_M = 0.25;
const HEIGHT_STEP_M = 0.25;
const CROWN_STEP_M = 0.05;
const BYTES_PER_TREE = 6;
const MOST = 255;

export function packTrees(trees: readonly SurveyedTree[]): Uint8Array {
  const places = new Int16Array(trees.length * 2);
  const sizes = new Uint8Array(trees.length * 2);
  trees.forEach(({ x, z, heightM, crownM }, i) => {
    places[i * 2] = Math.round(x / PLACE_STEP_M);
    places[i * 2 + 1] = Math.round(z / PLACE_STEP_M);
    sizes[i * 2] = Math.min(MOST, Math.round(heightM / HEIGHT_STEP_M));
    sizes[i * 2 + 1] = Math.min(MOST, Math.round(crownM / CROWN_STEP_M));
  });
  const packed = new Uint8Array(trees.length * BYTES_PER_TREE);
  packed.set(new Uint8Array(places.buffer));
  packed.set(sizes, places.byteLength);
  return packed;
}

export class TreeSurvey {
  readonly count: number;
  readonly #places: Int16Array;
  readonly #sizes: Uint8Array;

  constructor(packed: ArrayBuffer) {
    if (packed.byteLength % BYTES_PER_TREE !== 0) throw new Error("The tree survey is damaged.");
    this.count = packed.byteLength / BYTES_PER_TREE;
    this.#places = new Int16Array(packed, 0, this.count * 2);
    this.#sizes = new Uint8Array(packed, this.count * 4, this.count * 2);
  }

  treeAt(index: number): SurveyedTree {
    return {
      x: this.#places[index * 2] * PLACE_STEP_M,
      z: this.#places[index * 2 + 1] * PLACE_STEP_M,
      heightM: this.#sizes[index * 2] * HEIGHT_STEP_M,
      crownM: this.#sizes[index * 2 + 1] * CROWN_STEP_M,
    };
  }
}
