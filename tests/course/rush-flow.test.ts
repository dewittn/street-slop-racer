import { beforeAll, describe, expect, test } from "bun:test";
import tuning from "../../config/rush.json";
import { snapToRoad } from "../../src/course/planner";
import { findPath } from "../../src/course/path-search";
import { planRush } from "../../src/course/rush-chain";
import { angleBetween, bearingTo, bendCost, bendTowards, deadEndCost, goesStraightOn, straightRun } from "../../src/course/rush-flow";
import type { Anchor, Gate } from "../../src/course/types";
import { buildRoadNetwork, type RoadNetwork } from "../../src/world/road-network";
import { AREA, crossroads } from "../flat-world";
import { loadRussianHillNetwork } from "../russian-hill";

const NONE: ReadonlySet<number> = new Set();
const { flow } = tuning;
const QUARTER = Math.PI / 2;
const HERE = { x: 0, z: 0 };
const NORTHBOUND = { facing: 0, trend: 0 };

describe("how well a corner fits the way you are going", () => {
  test("straight ahead costs nothing, and behind costs the most", () => {
    const costs = [{ x: 0, z: -500 }, { x: 500, z: -500 }, { x: 500, z: 0 }, { x: 0, z: 500 }].map((spot) => bendCost(bendTowards(HERE, spot, NORTHBOUND)));
    expect(costs[0]).toBe(0);
    expect(costs).toEqual([...costs].sort((a, b) => a - b));
    expect(costs[3]).toBeGreaterThan(flow.costs.behind);
  });

  test("counts the general way as well as where the car points", () => {
    const north = { x: 0, z: -500 };
    expect(bendTowards(HERE, north, { facing: 0, trend: QUARTER })).toBeCloseTo(QUARTER * flow.trendShare);
    expect(bendTowards(HERE, north, { facing: QUARTER, trend: 0 })).toBeCloseTo(QUARTER);
  });

  test("a corner with nothing beyond it is a dead end", () => {
    const corner = { x: 0, z: -500 };
    expect(deadEndCost(corner, 0, [{ x: 0, z: -1000 }], 500)).toBe(0);
    expect(deadEndCost(corner, 0, [{ x: 500, z: -500 }], 500)).toBeCloseTo((QUARTER - flow.gentleRad) * flow.costs.deadEnd);
    expect(deadEndCost(corner, 0, [{ x: 0, z: -5000 }, HERE], 500)).toBeGreaterThan(2);
  });
});

describe("the drive to a corner", () => {
  const network = buildRoadNetwork(crossroads(), AREA);
  const pathBetween = (from: { x: number; z: number }, to: { x: number; z: number }) =>
    findPath(network, snapToRoad(network, from) as Anchor, snapToRoad(network, to) as Anchor, { closedEdges: NONE })!;

  test("knows how far you can go before the first turn", () => {
    expect(straightRun(network, pathBetween({ x: 0, z: 200 }, { x: 0, z: -200 }), 0)).toBeCloseTo(400, -1);
    const turning = straightRun(network, pathBetween({ x: 0, z: 200 }, { x: 200, z: 0 }), 0);
    expect(turning).toBeGreaterThan(180);
    expect(turning).toBeLessThan(230);
    expect(straightRun(network, pathBetween({ x: 0, z: 200 }, { x: 0, z: -200 }), QUARTER)).toBeLessThan(20);
  });

  test("knows whether the street goes on past the corner", () => {
    const [arriving] = pathBetween({ x: 0, z: 200 }, { x: 0, z: 20 });
    const { line } = network.edges[arriving.edgeId];
    const atCorner = { ...arriving, toS: arriving.heading === 1 ? line.length : 0 };
    expect(goesStraightOn(network, atCorner, NONE)).toBe(true);
    const beyond = pathBetween({ x: 0, z: -20 }, { x: 0, z: -200 })[0].edgeId;
    expect(goesStraightOn(network, atCorner, new Set([beyond]))).toBe(false);
  });
});

describe("a whole rush", () => {
  let hill: RoadNetwork;

  beforeAll(async () => {
    hill = await loadRussianHillNetwork();
  });

  test("keeps you moving forward, even in a small square", () => {
    const bends = [1, 2, 3, 4, 5, 6].flatMap((seed) => {
      const { gates, line } = planRush(hill, { speed: "fast", traffic: "light", seed, closedEdges: NONE })!.route;
      return gates.slice(1, -1).map((gate: Gate, i) => {
        const { dirX, dirZ } = line.at(gate.s - 12);
        return angleBetween(bearingTo(gate, gates[i + 2]), Math.atan2(dirX, -dirZ));
      });
    });
    const shareOver = (limit: number) => bends.filter((bend) => bend > limit).length / bends.length;
    expect(shareOver(QUARTER)).toBeLessThan(0.15);
    expect(shareOver(Math.PI / 4)).toBeLessThan(0.45);
  });
});
