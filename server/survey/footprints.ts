import { boxOf, isInsideRing } from "../../src/geo/polygon";
import { Projection, type Area, type Point } from "../../src/geo/projection";
import { SpatialGrid } from "../../src/geo/spatial-grid";
import { squaredGap } from "../../src/world/building-index";
import { polygonsOf, type OsmElement } from "../../src/world/osm";

type Footprint = { element: OsmElement; ring: Point[] };

const CELL_M = 50;

export class Footprints {
  readonly #grid = new SpatialGrid<Footprint>(CELL_M);

  constructor(area: Area, elements: readonly OsmElement[]) {
    const projection = new Projection(area);
    for (const element of elements) {
      for (const ring of ringsOf(element, projection)) this.#grid.insert({ element, ring }, boxOf(ring));
    }
  }

  at(point: Point): OsmElement | undefined {
    return this.allAt(point)[0];
  }

  allAt(point: Point): OsmElement[] {
    return [...this.#grid.near(point.x, point.z, 0)].filter(({ ring }) => isInsideRing(point, ring)).map(({ element }) => element);
  }

  nearest(point: Point, reach: number): OsmElement | undefined {
    let best: Footprint | undefined;
    let least = reach ** 2;
    for (const footprint of this.#grid.near(point.x, point.z, reach)) {
      const gap = isInsideRing(point, footprint.ring) ? 0 : squaredGap(point, footprint.ring);
      if (gap < least) [best, least] = [footprint, gap];
    }
    return best?.element;
  }
}

export function ringsOf(element: OsmElement, projection: Projection): Point[][] {
  return element.type === "node" ? [] : polygonsOf(element, projection).map(({ ring }) => ring);
}
