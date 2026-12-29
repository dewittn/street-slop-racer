import { SpatialGrid } from "../geo/spatial-grid";
import type { Box } from "../geo/polygon";
import type { Point } from "../geo/projection";
import { reachAt, type RoadEdge, type RoadNetwork } from "./road-network";

export type RoadHit = { edge: RoadEdge; s: number; distance: number; side: number };

const CELL_M = 30;

export class RoadIndex {
  readonly #grid = new SpatialGrid<RoadEdge>(CELL_M);

  constructor(network: RoadNetwork) {
    for (const edge of network.edges) {
      edge.line.points.slice(1).forEach((b, i) => {
        const a = edge.line.points[i];
        this.#grid.insert(edge, {
          minX: Math.min(a.x, b.x),
          maxX: Math.max(a.x, b.x),
          minZ: Math.min(a.z, b.z),
          maxZ: Math.max(a.z, b.z),
        });
      });
    }
  }

  edgesNear({ x, z }: Point, radius: number): Set<RoadEdge> {
    return this.#grid.near(x, z, radius);
  }

  edgesWithin(box: Box): Set<RoadEdge> {
    return this.#grid.within(box);
  }

  hitsNear(point: Point, radius: number): RoadHit[] {
    const hits: RoadHit[] = [];
    for (const edge of this.edgesNear(point, radius)) {
      const { s, distance, side } = edge.line.nearest(point);
      if (distance <= radius) hits.push({ edge, s, distance, side });
    }
    return hits.sort((a, b) => a.distance - b.distance);
  }

  surfaceAt(point: Point, radius = 14): RoadHit | undefined {
    return this.hitsNear(point, radius).find(({ edge, s, side, distance }) => distance <= reachAt(edge, s, side));
  }

  isClearOfRoads(point: Point, margin: number, reach = 20): boolean {
    return this.hitsNear(point, reach).every(({ edge, s, side, distance }) => distance > reachAt(edge, s, side) + margin);
  }
}
