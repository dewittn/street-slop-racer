import { beforeAll, describe, expect, test } from "bun:test";
import { DistanceField } from "../../src/course/distance-field";
import { snapToRoad } from "../../src/course/planner";
import { planRivalRoutes } from "../../src/course/rival-routes";
import type { Anchor, CourseDraft } from "../../src/course/types";
import { buildRoadNetwork, type RoadNetwork } from "../../src/world/road-network";
import { AREA, crossroads, way } from "../flat-world";
import { loadRussianHillNetwork } from "../russian-hill";

describe("DistanceField", () => {
  const ring = way(3, { highway: "residential", name: "Ring Road" }, [
    { x: 300, z: 0, node: 3 },
    { x: 300, z: 300, node: 6 },
    { x: 0, z: 300, node: 5 },
  ]);
  const network = buildRoadNetwork(crossroads([ring]), AREA);
  const at = (x: number, z: number) => snapToRoad(network, { x, z }) as Anchor;

  test("measures the shortest drive, not the straight line", () => {
    const field = new DistanceField(network, at(0, 200), new Set());
    expect(field.from(at(-250, 0))).toBeCloseTo(450, 0);
    expect(field.from(at(0, 250))).toBeCloseTo(50, 0);
  });

  test("goes around closed streets, and says when there is no way", () => {
    const target = at(150, 300);
    const north = at(0, 200).edgeId;
    expect(new DistanceField(network, target, new Set()).from(at(-100, 0))).toBeCloseTo(550, -1);
    expect(new DistanceField(network, target, new Set([north])).from(at(-100, 0))).toBeCloseTo(850, -2);
    expect(new DistanceField(network, target, new Set([north, at(150, 0).edgeId])).from(at(-100, 0))).toBe(Infinity);
  });
});

describe("rival routes on Russian Hill", () => {
  let network: RoadNetwork;
  let draft: CourseDraft;
  beforeAll(async () => {
    network = await loadRussianHillNetwork();
    const at = (x: number, z: number) => snapToRoad(network, { x, z }) as Anchor;
    draft = { isCircuit: false, isOpen: true, usesStops: true, laps: 1, start: at(-400, 300), finish: at(400, -400), stops: [at(0, 0)], closedEdges: new Set() };
  });

  test("spread out, but share the starting grid, the checkpoint and the finish", () => {
    const routes = planRivalRoutes(network, draft, 5);
    expect(routes).toHaveLength(5);
    expect(new Set(routes.map((route) => route.edgeIds.join())).size).toBeGreaterThanOrEqual(4);
    const [first, ...others] = routes;
    for (const other of others) {
      for (const s of [0, 15, 30]) expect(Math.hypot(other.line.at(s).x - first.line.at(s).x, other.line.at(s).z - first.line.at(s).z)).toBeLessThan(0.5);
      expect(other.gates.map(({ kind }) => kind)).toEqual(["start", "checkpoint", "finish"]);
      expect(Math.hypot(other.gates[1].x - first.gates[1].x, other.gates[1].z - first.gates[1].z)).toBeLessThan(5);
    }
  });

  test("don't take absurd detours or closed streets", () => {
    const [shortest] = planRivalRoutes(network, draft, 1);
    const closed = shortest.edgeIds[Math.floor(shortest.edgeIds.length / 3)];
    const routes = planRivalRoutes(network, { ...draft, closedEdges: new Set([closed]) }, 5);
    const lengths = routes.map(({ raceLength }) => raceLength);
    expect(Math.max(...lengths)).toBeLessThan(Math.min(...lengths) * 1.36);
    expect(routes.some(({ edgeIds }) => edgeIds.includes(closed))).toBe(false);
  });
});
