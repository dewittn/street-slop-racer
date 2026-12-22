import { Projection, type Area, type Point } from "../src/geo/projection";
import type { OsmData, OsmWay, Tags } from "../src/world/osm";
import { Terrain } from "../src/world/terrain";
import { Ground } from "../src/world/ground";

export const AREA: Area = { lat: 40, lon: -100, size: 1000 };
const projection = new Projection(AREA);

export function flatTerrain(heightAt: (x: number, z: number) => number = () => 0, half = 1000): Terrain {
  const cellSize = 5;
  const cells = (half * 2) / cellSize + 1;
  const elevations = new Float32Array(cells * cells);
  for (let i = 0; i < elevations.length; i++) {
    elevations[i] = 100 + heightAt((i % cells) * cellSize - half, Math.floor(i / cells) * cellSize - half);
  }
  return new Terrain({ cells, cellSize, half }, elevations);
}

export function flatGround(heightAt?: (x: number, z: number) => number): Ground {
  return new Ground(flatTerrain(heightAt), []);
}

export function way(id: number, tags: Tags, points: (Point & { node: number })[]): OsmWay {
  return {
    type: "way",
    id,
    tags,
    nodes: points.map((point) => point.node),
    geometry: points.map((point) => projection.toLatLon(point)),
  };
}

export function crossroads(extra: OsmWay[] = []): OsmData {
  const center = { x: 0, z: 0, node: 1 };
  return {
    elements: [
      way(1, { highway: "residential", name: "West Street" }, [{ x: -300, z: 0, node: 2 }, center, { x: 300, z: 0, node: 3 }]),
      way(2, { highway: "primary", name: "North Street" }, [{ x: 0, z: -300, node: 4 }, center, { x: 0, z: 300, node: 5 }]),
      ...extra,
    ],
  };
}
