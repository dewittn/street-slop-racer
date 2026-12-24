import { describe, expect, test } from "bun:test";
import { GRID_DEPTH_M, snapToRoad } from "../../src/course/planner";
import { startStreet } from "../../src/course/start-street";
import type { Anchor } from "../../src/course/types";
import type { Point } from "../../src/geo/projection";
import type { OsmWay } from "../../src/world/osm";
import { buildRoadNetwork, type RoadNetwork } from "../../src/world/road-network";
import { AREA, crossroads, way } from "../flat-world";

const NOTHING_CLOSED = new Set<number>();
const crossing = networkOf(crossroads().elements as OsmWay[]);

function networkOf(elements: OsmWay[]): RoadNetwork {
  return buildRoadNetwork({ elements }, AREA);
}

function startAt(network: RoadNetwork, point: Point, { isForward = true, gridM = GRID_DEPTH_M, closedEdges = NOTHING_CLOSED as ReadonlySet<number> } = {}) {
  const { edgeId, s } = snapToRoad(network, point) as Anchor;
  return startStreet(network, { edge: network.edges[edgeId], s, isForward }, { closedEdges, gridM });
}

describe("room for a starting grid", () => {
  test("one car needs only its own piece of street", () => {
    const { line, startS, edgeIds } = startAt(crossing, { x: 5, z: 0 }, { gridM: 0 });
    expect(edgeIds).toHaveLength(1);
    expect(line.length).toBeCloseTo(300, 0);
    expect(startS).toBeCloseTo(5, 0);
  });

  test("reaches back over a crossing when the street behind the start is short", () => {
    const { line, startS, edgeIds } = startAt(crossing, { x: 5, z: 0 });
    expect(edgeIds).toHaveLength(2);
    expect(startS).toBeCloseTo(305, 0);
    expect(line.at(startS)).toMatchObject({ x: expect.closeTo(5, 0), z: expect.closeTo(0, 0), dirX: expect.closeTo(1) });
    expect(line.at(startS - GRID_DEPTH_M).x).toBeCloseTo(5 - GRID_DEPTH_M, 0);
  });

  test("works the same facing the other way", () => {
    const { line, startS } = startAt(crossing, { x: -5, z: 0 }, { isForward: false });
    expect(line.at(startS)).toMatchObject({ x: expect.closeTo(-5, 0), dirX: expect.closeTo(-1) });
    expect(line.at(startS - GRID_DEPTH_M).x).toBeCloseTo(-5 + GRID_DEPTH_M, 0);
  });

  test("moves the front row on when the street begins right behind it", () => {
    const { line, startS, edgeIds } = startAt(crossing, { x: -295, z: 0 });
    expect(edgeIds).toHaveLength(1);
    expect(startS).toBe(GRID_DEPTH_M);
    expect(line.at(startS).x).toBeCloseTo(-300 + GRID_DEPTH_M, 0);
  });

  test("a closed street is no room to stand", () => {
    const west = crossing.edges.filter(({ line }) => line.at(line.length / 2).x < -10).map(({ id }) => id);
    const { startS, edgeIds } = startAt(crossing, { x: 5, z: 0 }, { closedEdges: new Set(west) });
    expect(edgeIds).toHaveLength(1);
    expect(startS).toBe(GRID_DEPTH_M);
  });

  test("a loop of short streets doesn't go round forever", () => {
    const corners = [{ x: 0, z: 0, node: 1 }, { x: 8, z: 0, node: 2 }, { x: 8, z: 8, node: 3 }, { x: 0, z: 8, node: 4 }];
    const network = networkOf(corners.map((corner, i) => way(i + 1, { highway: "residential", name: "Ring" }, [corner, corners[(i + 1) % 4]])));
    const { line, startS } = startAt(network, { x: 4, z: 0 });
    expect(startS).toBeLessThanOrEqual(line.length);
  });
});
