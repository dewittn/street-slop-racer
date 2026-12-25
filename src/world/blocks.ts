import settings from "../../config/scenery.json";
import { signedArea } from "../geo/polygon";
import type { Point } from "../geo/projection";
import type { Building } from "./buildings";
import type { District, ZoneMap } from "./districts";

export type BlockKind = keyof typeof settings.blocks;
export type Block = (typeof settings.blocks)[BlockKind];

const KINDS = Object.keys(settings.blocks) as BlockKind[];
const { blockCellM: CELL_M, denseHeightM } = settings;

export class BlockMap {
  readonly #half: number;
  readonly #perSide: number;
  readonly #zones: ZoneMap;
  readonly #votes: Float32Array;
  readonly #volumes: Float32Array;
  readonly #areas: Float32Array;
  readonly #codes: Uint8Array;

  constructor(half: number, buildings: readonly Building[], zones: ZoneMap) {
    this.#half = half;
    this.#perSide = Math.ceil((half * 2) / CELL_M);
    this.#zones = zones;
    this.#votes = new Float32Array(this.#perSide ** 2 * KINDS.length);
    this.#volumes = new Float32Array(this.#perSide ** 2);
    this.#areas = new Float32Array(this.#perSide ** 2);
    this.#codes = new Uint8Array(this.#perSide ** 2);
    for (const { center, ring, height, district } of buildings) {
      const cell = this.#cellAt(center);
      const area = Math.abs(signedArea(ring));
      this.#votes[cell * KINDS.length + KINDS.indexOf(district ?? "unknown")] += area;
      this.#volumes[cell] += area * height;
      this.#areas[cell] += area;
    }
  }

  kindAt(point: Point): BlockKind {
    const cell = this.#cellAt(point);
    this.#codes[cell] ||= KINDS.indexOf(this.#judge(cell)) + 1;
    return KINDS[this.#codes[cell] - 1];
  }

  at(point: Point): Block {
    return settings.blocks[this.kindAt(point)];
  }

  builtShareAt(point: Point): number {
    const cells = this.#cellsAround(this.#cellAt(point));
    return cells.reduce((total, near) => total + this.#areas[near], 0) / (cells.length * CELL_M ** 2);
  }

  #cellsAround(cell: number): number[] {
    const cells: number[] = [];
    const [column, row] = [cell % this.#perSide, Math.floor(cell / this.#perSide)];
    for (let z = Math.max(0, row - 1); z <= Math.min(this.#perSide - 1, row + 1); z++) {
      for (let x = Math.max(0, column - 1); x <= Math.min(this.#perSide - 1, column + 1); x++) cells.push(z * this.#perSide + x);
    }
    return cells;
  }

  #judge(cell: number): BlockKind {
    const votes = KINDS.map(() => 0);
    let volume = 0;
    const [column, row] = [cell % this.#perSide, Math.floor(cell / this.#perSide)];
    for (const near of this.#cellsAround(cell)) {
      volume += this.#volumes[near];
      votes.forEach((_, i) => (votes[i] += this.#votes[near * KINDS.length + i]));
    }
    const area = votes.reduce((total, vote) => total + vote, 0);
    if (area === 0) return this.#zoneAt(column, row) ?? "open";
    if (volume / area > denseHeightM) return "dense";
    return KINDS[votes.indexOf(Math.max(...votes))];
  }

  #zoneAt(column: number, row: number): District | undefined {
    return this.#zones.at({ x: (column + 0.5) * CELL_M - this.#half, z: (row + 0.5) * CELL_M - this.#half });
  }

  #cellAt({ x, z }: Point): number {
    return this.#slot(z) * this.#perSide + this.#slot(x);
  }

  #slot(value: number): number {
    return Math.min(this.#perSide - 1, Math.max(0, Math.floor((value + this.#half) / CELL_M)));
  }
}
