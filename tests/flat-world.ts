import { blurred } from "../src/geo/blur";
import { Projection, type Area, type Point } from "../src/geo/projection";
import type { OsmData, OsmWay, Tags } from "../src/world/osm";
import { buildCity } from "../src/world/build-city";
import type { City } from "../src/world/city";
import { Ground } from "../src/world/ground";
import { buildRoadNetwork } from "../src/world/road-network";
import { Terrain, type TerrainData } from "../src/world/terrain";

export const AREA: Area = { lat: 40, lon: -100, size: 1000 };
const projection = new Projection(AREA);

export function flatTerrain(heightAt: (x: number, z: number) => number = () => 0, half = 1000): Terrain {
  const cellSize = 5;
  const cells = (half * 2) / cellSize + 1;
  const elevations = new Float32Array(cells * cells);
  for (let i = 0; i < elevations.length; i++) {
    elevations[i] = 100 + heightAt((i % cells) * cellSize - half, Math.floor(i / cells) * cellSize - half);
  }
  return new Terrain({ shape: { cells, cellSize, half }, elevations: blurred(elevations, cells, 2), base: elevations[Math.floor(elevations.length / 2)], isFine: false });
}

export function levelTerrain({ shape, heights }: Pick<Terrain, "shape" | "heights">): TerrainData {
  return { shape, elevations: heights, base: heights[Math.floor(heights.length / 2)], isFine: false, isSurveyed: false };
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

export function square(id: number, tags: Tags, { x, z }: Point, size: number): OsmWay {
  const corners = [{ x, z }, { x: x + size, z }, { x: x + size, z: z + size }, { x, z: z + size }, { x, z }];
  return way(id, tags, corners.map((corner, i) => ({ ...corner, node: id * 10 + (i % 4) })));
}

export function flatCity(streets: OsmWay[], scenery: OsmData["elements"], heightAt?: (x: number, z: number) => number): City {
  const { shape, heights } = flatTerrain(heightAt);
  const network = buildRoadNetwork({ elements: streets }, AREA);
  return buildCity({ area: AREA, network, scenery: { elements: scenery }, terrain: levelTerrain({ shape, heights }), drivingSide: "right", streets: { elements: streets } });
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
