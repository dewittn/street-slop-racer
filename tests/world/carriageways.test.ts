import { expect, test } from "bun:test";
import settings from "../../config/bridges.json";
import { separateCarriageways } from "../../src/world/carriageways";
import { markHighways } from "../../src/world/highways";
import type { OsmWay } from "../../src/world/osm";
import { RoadIndex } from "../../src/world/road-index";
import { buildRoadNetwork, type RoadNetwork } from "../../src/world/road-network";
import { SurfaceContacts } from "../../src/world/surface-contacts";
import { AREA, way } from "../flat-world";

const MOTORWAY = { highway: "motorway", oneway: "yes", lanes: "3" };

test("opposite carriageways that overlap get narrower until they fit side by side", () => {
  const [before, after] = separated([west(1, 0), east(2, 9)]);
  expect(before[0].halfWidth + before[1].halfWidth).toBeGreaterThan(9);
  expect(after[0].halfWidth + after[1].halfWidth).toBeLessThanOrEqual(9.01);
});

test("a carriageway never gets narrower than its lanes need", () => {
  const [, after] = separated([west(1, 0), east(2, 4)]);
  for (const { halfWidth } of after) expect(halfWidth * 2).toBeGreaterThanOrEqual(3 * settings.carriageway.leastLaneM - 0.01);
});

test("carriageways with room between them keep their width", () => {
  const [before, after] = separated([west(1, 0), east(2, 40)]);
  expect(after.map(({ halfWidth }) => halfWidth)).toEqual(before.map(({ halfWidth }) => halfWidth));
});

function separated(ways: OsmWay[]): [RoadNetwork["edges"], RoadNetwork["edges"]] {
  const network = markHighways(buildRoadNetwork({ elements: ways }, AREA));
  return [network.edges, separateCarriageways(network, new SurfaceContacts(network, new RoadIndex(network), network.edges, settings.sampleM)).edges];
}

function west(id: number, z: number): OsmWay {
  return way(id, MOTORWAY, [{ x: 400, z, node: id * 10 }, { x: -400, z, node: id * 10 + 1 }]);
}

function east(id: number, z: number): OsmWay {
  return way(id, MOTORWAY, [{ x: -400, z, node: id * 10 }, { x: 400, z, node: id * 10 + 1 }]);
}
