import settings from "../../config/scenery.json";
import type { Point } from "../geo/projection";
import type { SpatialGrid } from "../geo/spatial-grid";
import { gridOfPaths, type Path } from "./paths";
import { isAisle } from "./stalls";

const { stall } = settings.paths;

export class Drives {
  readonly #paths: SpatialGrid<Path>;
  readonly #widestM: number;

  constructor(paths: readonly Path[]) {
    const drives = paths.filter((path) => isAisle(path) || path.kind === "driveway");
    this.#paths = gridOfPaths(drives);
    this.#widestM = drives.reduce((widest, path) => Math.max(widest, pavedReach(path)), 0);
  }

  isBeside(spot: Point, marginM: number): boolean {
    for (const path of this.#paths.near(spot.x, spot.z, this.#widestM + marginM)) {
      if (path.line.nearest(spot).distance <= pavedReach(path) + marginM) return true;
    }
    return false;
  }
}

function pavedReach(path: Path): number {
  return path.widthM / 2 + (isAisle(path) ? stall.depthM : 0);
}
