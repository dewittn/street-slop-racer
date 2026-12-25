import type { Point } from "../../geo/projection";
import type { Terrain } from "../../world/terrain";
import { look } from "./look";

const { terrain: style } = look;
const DRY_M = 0.2;

export class DrawnLand {
  readonly #terrain: Terrain;

  constructor(terrain: Terrain) {
    this.#terrain = terrain;
  }

  heightOf(index: number): number {
    const height = this.#terrain.heights[index];
    return Math.max(height - this.#roadDrop(index), Math.min(height, this.#terrain.seaLevel + DRY_M));
  }

  at({ x, z }: Point): number {
    const { cells, cellSize, half } = this.#terrain.shape;
    const [column, row] = [(x + half) / cellSize, (z + half) / cellSize];
    const [left, top] = [Math.floor(column), Math.floor(row)];
    const [across, down] = [column - left, row - top];
    const corner = top * cells + left;
    const [right, below] = [this.heightOf(corner + 1), this.heightOf(corner + cells)];
    if (across + down < 1) {
      const near = this.heightOf(corner);
      return near + across * (right - near) + down * (below - near);
    }
    const far = this.heightOf(corner + cells + 1);
    return far + (1 - across) * (below - far) + (1 - down) * (right - far);
  }

  #roadDrop(index: number): number {
    const bed = this.#terrain.roadBed[index];
    if (bed === 0 && !this.#terrain.isByRoad(index)) return 0;
    const bend = Math.max(0, this.#bendAt(index) - style.freeBendM) * style.bendDropShare;
    return (bed > 0 ? bed : style.vergeDropM) + Math.min(style.maxBendDropM, bend);
  }

  #bendAt(index: number): number {
    const { heights, shape } = this.#terrain;
    const centre = heights[index] * 2;
    const across = Math.abs(heights[index - 1] + heights[index + 1] - centre);
    const down = Math.abs(heights[index - shape.cells] + heights[index + shape.cells] - centre);
    return Math.max(across, down) || 0;
  }
}
