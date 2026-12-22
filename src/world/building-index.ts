import { boxOf, isInsidePolygon } from "../geo/polygon";
import type { Point } from "../geo/projection";
import { projectOnSegment } from "../geo/polyline";
import { SpatialGrid } from "../geo/spatial-grid";
import type { Building } from "./buildings";

const CELL_M = 25;

export class BuildingIndex<T extends Building> {
  readonly #grid = new SpatialGrid<T>(CELL_M);

  constructor(buildings: readonly T[]) {
    for (const building of buildings) this.#grid.insert(building, boxOf(building.ring));
  }

  at(point: Point): T | undefined {
    for (const building of this.#grid.near(point.x, point.z, 0)) {
      if (isInsidePolygon(point, building)) return building;
    }
    return undefined;
  }

  gapFrom(point: Point, reach: number, ignores: (building: T) => boolean = () => false): number {
    let best = reach * reach;
    for (const building of this.#grid.near(point.x, point.z, reach)) {
      if (ignores(building)) continue;
      const { ring } = building;
      for (let i = 0; i < ring.length; i++) {
        best = Math.min(best, projectOnSegment(point, ring[i], ring[(i + 1) % ring.length]).distanceSquared);
      }
    }
    return Math.sqrt(best);
  }
}
