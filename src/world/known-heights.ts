import settings from "../../config/buildings.json";
import { pointBox } from "../geo/polygon";
import type { Point } from "../geo/projection";
import { SpatialGrid } from "../geo/spatial-grid";
import { sizeOf, type BuildingShape } from "./building-kind";

type Measured = BuildingShape & { center: Point };

const { reachM, least } = settings.knownHeights;

export class KnownHeights {
  readonly #measured = new SpatialGrid<Measured & { height: number }>(reachM);

  constructor(buildings: readonly Measured[]) {
    for (const building of buildings) {
      if (building.height !== undefined) this.#measured.insert({ ...building, height: building.height }, pointBox(building.center));
    }
  }

  around({ center, ...shape }: Measured): number | undefined {
    const size = widthClass(shape);
    const heights: number[] = [];
    this.#measured.forEachNear(center.x, center.z, reachM, (other) => {
      const gap = Math.hypot(other.center.x - center.x, other.center.z - center.z);
      if (gap <= reachM && widthClass(other) === size) heights.push(other.height);
    });
    if (heights.length < least) return undefined;
    return heights.sort((a, b) => a - b)[Math.floor(heights.length / 2)];
  }
}

function widthClass({ footprint }: BuildingShape): string {
  return footprint < settings.shedM2 ? "shed" : sizeOf({ footprint });
}
