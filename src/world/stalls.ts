import settings from "../../config/scenery.json";
import { pointBox } from "../geo/polygon";
import type { Pose } from "../geo/polyline";
import type { Point } from "../geo/projection";
import { SpatialGrid } from "../geo/spatial-grid";
import type { City } from "./city";
import type { Path } from "./paths";

export type Lots = Pick<City, "paths" | "roads" | "ground" | "cover" | "half">;

const { stall } = settings.paths;
const TURN_REACH_M = 0.8;
const GRID_CELL_M = 25;
const GRID_STEP_M = 4;

export class Stalls {
  readonly #lots: Lots;
  readonly #aisles = new SpatialGrid<Path>(GRID_CELL_M);

  constructor(lots: Lots) {
    this.#lots = lots;
    for (const path of lots.paths.filter(isAisle)) {
      for (const spot of path.line.resampled(GRID_STEP_M)) this.#aisles.insert(path, pointBox(spot));
    }
  }

  isFreeAt(path: Path, spot: Point): boolean {
    if (!this.isOnLand(spot) || !this.#lots.roads.isClearOfRoads(spot, stall.roadGapM)) return false;
    return [...this.#aisles.near(spot.x, spot.z, stall.depthM)].every((other) => other === path || other.line.nearest(spot).distance > other.widthM / 2);
  }

  isOnLand({ x, z }: Point): boolean {
    const { cover, ground, half } = this.#lots;
    if (Math.max(Math.abs(x), Math.abs(z)) > half) return false;
    return !ground.terrain.isShapedAt(x, z) && cover.kindAt(ground.terrain.indexAt(x, z)) !== "water";
  }
}

export function isAisle({ kind }: Path): boolean {
  return kind === "parking_aisle";
}

export function stallLines({ line }: Path, from = 0, to = line.length): number[] {
  const last = Math.min(to, line.length - stall.endGapM);
  const first = Math.ceil(Math.max(from, stall.endGapM) / stall.widthM);
  return Array.from({ length: Math.max(0, Math.ceil(last / stall.widthM) - first) }, (_, i) => (first + i) * stall.widthM);
}

export function besidePath({ line }: Path, s: number, offset: number): Pose {
  const { x, z, dirX, dirZ } = line.smoothAt(s, TURN_REACH_M);
  return { x: x - dirZ * offset, z: z + dirX * offset, dirX, dirZ };
}
