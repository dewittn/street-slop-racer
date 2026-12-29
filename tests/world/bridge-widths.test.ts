import { describe, expect, test } from "bun:test";
import settings from "../../config/bridges.json";
import { segmentsCross } from "../../src/geo/polyline";
import { collideWithWalls } from "../../src/sim/collision";
import type { City } from "../../src/world/city";
import type { OsmWay, Tags } from "../../src/world/osm";
import { reachAt, widestReach, type RoadEdge } from "../../src/world/road-network";
import { flatCity, square, way } from "../flat-world";

const STREET = { highway: "residential" };
const BRIDGE = { ...STREET, bridge: "yes", layer: "1" };
const UNDER = way(1, { highway: "motorway" }, [{ x: -400, z: 0, node: 1 }, { x: 400, z: 0, node: 2 }]);
const HALF_WIDE_M = settings.widths.wideM / 2;

describe("a two lane bridge", () => {
  const city = flatCity(crossing(STREET), []);
  const bridge = mappedBridge(city);

  test("has room for three cars, and keeps its two lanes", () => {
    expect(bridge.halfWidth).toBeLessThan(HALF_WIDE_M);
    for (const side of [-1, 1]) expect(reachAt(bridge, bridge.line.length / 2, side)).toBeCloseTo(HALF_WIDE_M);
    expect(bridge.lanesForward + bridge.lanesBackward).toBe(2);
  });

  test("carries a car up to its rails", () => {
    const { x, z } = bridge.line.offsetAt(bridge.line.length * 0.2, HALF_WIDE_M - 0.2);
    expect(city.ground.heightAt(x, z, Infinity)).toBeGreaterThan(settings.clearance.leastM / 2);
    expect(city.roads.surfaceAt({ x, z })?.edge.id).toBe(bridge.id);
  });

  test("has rails that curve away from the road where they begin", () => {
    const furthest = city.barriers.runs.filter(({ posts }) => Math.abs(posts[0].x) < 20 && Math.abs(posts[0].z) > 20).flatMap(({ posts }) => posts.map(({ x }) => Math.abs(x)));
    expect(Math.max(...furthest)).toBeCloseTo(HALF_WIDE_M + settings.barriers.mouth.reachM, 0);
  });

  test("meets the street without a step in its width", () => {
    for (const node of city.network.nodes.filter(({ edges }) => edges.length === 2)) {
      const [a, b] = node.edges.map((id) => widthAt(city.network.edges[id], node.id));
      expect(a).toBeCloseTo(b);
    }
  });
});

test("a bridge stays as narrow as mapped where a building stands beside it", () => {
  const tower = square(90, { building: "yes", "building:levels": "12" }, { x: 5.2, z: -10 }, 20);
  const bridge = mappedBridge(flatCity(crossing(STREET), [tower]));
  expect(reachAt(bridge, bridge.line.length / 2, sideOf(bridge, 1))).toBeLessThan(HALF_WIDE_M - 0.4);
  expect(reachAt(bridge, bridge.line.length / 2, sideOf(bridge, -1))).toBeCloseTo(HALF_WIDE_M);
});

test("highways keep the width they had", () => {
  const { network } = flatCity(crossing({ highway: "motorway" }), []);
  for (const edge of network.edges) expect(widestReach(edge)).toBe(edge.halfWidth);
});

describe("a bridge with a second way on", () => {
  const fork = { x: 0, z: 20, node: 5 };
  const wide = { highway: "primary", oneway: "yes", lanes: "5" };
  const narrow = { highway: "primary", oneway: "yes", lanes: "2" };
  const city = flatCity(
    [
      UNDER,
      way(2, wide, [{ x: 0, z: -450, node: 3 }, { x: 0, z: -40, node: 4 }]),
      way(3, { ...wide, bridge: "yes", layer: "1" }, [{ x: 0, z: -40, node: 4 }, fork]),
      way(4, { ...narrow, bridge: "yes", layer: "1" }, [fork, { x: -30, z: 90, node: 6 }]),
      way(5, { ...narrow, bridge: "yes", layer: "1" }, [fork, { x: 30, z: 90, node: 7 }]),
      way(6, narrow, [{ x: -30, z: 90, node: 6 }, { x: -120, z: 450, node: 8 }]),
      way(7, narrow, [{ x: 30, z: 90, node: 7 }, { x: 120, z: 450, node: 9 }]),
    ],
    [],
  );

  test("eases each piece out to the wider one", () => {
    const [, piece, ...arms] = city.network.edges.filter(({ rank, isHighway }) => rank > 0 && !isHighway);
    const width = reachAt(piece, piece.line.length, 1);
    for (const arm of arms.slice(0, 2)) expect(Math.max(reachAt(arm, 0, -1), reachAt(arm, 0, 1))).toBeCloseTo(width);
  });

  test("closes the sides of the bridge where it splits", () => {
    for (let z = -20; z <= 45; z += 0.5) for (const side of [-1, 1]) expect(isRailed(city, z, side)).toBe(true);
  });

  test("keeps rails off every lane", () => {
    const streets = city.network.edges.filter(({ isHighway }) => !isHighway);
    const places = streets.flatMap((edge) => Array.from({ length: Math.floor(edge.line.length) }, (_, s) => ({ edge, s })));
    for (const { edge, s } of places) {
      for (const share of [-0.6, 0, 0.6]) expect(touchesRail(city, edge, s, share)).toBe(false);
    }
  });
});

function crossing(tags: Tags): OsmWay[] {
  const [south, north] = [{ x: 0, z: -40, node: 4 }, { x: 0, z: 40, node: 5 }];
  return [
    UNDER,
    way(2, tags, [{ x: 0, z: -450, node: 3 }, south]),
    way(3, { ...BRIDGE, ...tags }, [south, north]),
    way(4, tags, [north, { x: 0, z: 450, node: 6 }]),
  ];
}

function mappedBridge({ network }: City): RoadEdge {
  const found = network.edges.find(({ isBridge, isRamp }) => isBridge && !isRamp);
  if (!found) throw new Error("no bridge");
  return found;
}

function sideOf({ line }: RoadEdge, x: number): number {
  return Math.sign(line.offsetAt(line.length / 2, 1).x) === x ? 1 : -1;
}

function widthAt(edge: RoadEdge, nodeId: number): number {
  return reachAt(edge, edge.from === nodeId ? 0 : edge.line.length, 1);
}

function isRailed({ barriers }: City, z: number, side: number): boolean {
  const [inside, outside] = [{ x: 0, z }, { x: side * 60, z }];
  return barriers.runs.some(({ posts }) => posts.slice(1).some((post, i) => post.y > 2 && segmentsCross(inside, outside, posts[i], post) !== undefined));
}

function touchesRail(city: City, edge: RoadEdge, s: number, share: number): boolean {
  const { x, z } = edge.line.offsetAt(s, share * edge.halfWidth);
  const y = city.ground.heightAt(x, z, Infinity);
  return collideWithWalls({ x, y, z, heading: 0, vx: 0, vz: 0, yawRate: 0 }, city.walls) !== undefined;
}
