import { expect, test } from "bun:test";
import { markHighways } from "../../src/world/highways";
import type { OsmData, Tags } from "../../src/world/osm";
import { buildRoadNetwork } from "../../src/world/road-network";
import { AREA, way } from "../flat-world";

const TRUNK = { highway: "trunk", oneway: "yes" };

test("motorways and their ramps are highways, streets are not", () => {
  expect(highwaysIn([road(1, { highway: "motorway" }, 0), road(2, { highway: "motorway_link" }, 50), road(3, { highway: "primary" }, 100)])).toEqual([1, 2]);
});

test("a long trunk road without crossings is a highway", () => {
  expect(highwaysIn([road(1, TRUNK, 0)])).toEqual([1]);
});

test("a trunk road with ordinary crossings is a street", () => {
  const crossing = (id: number, x: number, node: number) => way(id, { highway: "residential" }, [{ x, z: -100, node: id * 10 }, { x, z: 0, node }]);
  const trunk = way(1, TRUNK, [-400, -200, 0, 200, 400].map((x, i) => ({ x, z: 0, node: 100 + i })));
  expect(highwaysIn([trunk, crossing(2, -200, 101), crossing(3, 0, 102), crossing(4, 200, 103)])).toEqual([]);
});

test("a trunk road that stops at traffic lights is a street", () => {
  const signal = { type: "node" as const, id: 900, lat: AREA.lat, lon: AREA.lon, tags: { highway: "traffic_signals" } };
  expect(highwaysIn([road(1, TRUNK, 0), signal])).toEqual([]);
});

function road(id: number, tags: Tags, z: number) {
  return way(id, tags, [{ x: -400, z, node: id * 10 }, { x: 400, z, node: id * 10 + 1 }]);
}

function highwaysIn(elements: OsmData["elements"]): number[] {
  const { edges } = markHighways(buildRoadNetwork({ elements }, AREA));
  return edges.filter(({ isHighway }) => isHighway).map(({ id }) => id + 1);
}
