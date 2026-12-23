import { beforeAll, describe, expect, test } from "bun:test";
import tuning from "../../config/rush.json";
import { findCorners } from "../../src/course/corners";
import { DistanceField } from "../../src/course/distance-field";
import { snapToRoad } from "../../src/course/planner";
import { planRush, type RushCourse, type RushOptions } from "../../src/course/rush-chain";
import { legSeconds, parSeconds, slackAt } from "../../src/course/rush-clock";
import type { Anchor } from "../../src/course/types";
import { buildRoadNetwork, type RoadNetwork } from "../../src/world/road-network";
import { AREA, crossroads, way } from "../flat-world";
import { loadRussianHillNetwork } from "../russian-hill";

const NONE: ReadonlySet<number> = new Set();
let hill: RoadNetwork;

beforeAll(async () => {
  hill = await loadRussianHillNetwork();
});

function planOnHill(changes: Partial<RushOptions> = {}): RushCourse {
  const course = planRush(hill, { speed: "fast", traffic: "light", seed: 7, closedEdges: NONE, ...changes });
  if (!course) throw new Error("no rush on Russian Hill");
  return course;
}

function namesOf({ route }: RushCourse): string[] {
  return route.gates.slice(1).map(({ corner }) => corner!.streets.join(" & "));
}

describe("finding corners", () => {
  test("a corner is where two differently named streets cross", () => {
    const corners = findCorners(buildRoadNetwork(crossroads(), AREA), NONE);
    expect(corners).toHaveLength(1);
    expect(corners[0]).toMatchObject({ x: 0, z: 0, streets: ["North Street", "West Street"], isCrossroads: true });
  });

  test("closing one of the streets takes the corner away", () => {
    const network = buildRoadNetwork(crossroads(), AREA);
    const west = network.edges.filter(({ name }) => name === "West Street").map(({ id }) => id);
    expect(findCorners(network, new Set(west))).toHaveLength(0);
  });

  test("both roadways of a divided street make one corner that reaches across", () => {
    const divided = way(3, { highway: "primary", name: "North Street", oneway: "yes" }, [
      { x: 30, z: -300, node: 10 },
      { x: 30, z: 0, node: 11 },
      { x: 30, z: 300, node: 12 },
    ]);
    const { elements } = crossroads([divided]);
    const west = way(1, { highway: "residential", name: "West Street" }, [
      { x: -300, z: 0, node: 2 },
      { x: 0, z: 0, node: 1 },
      { x: 30, z: 0, node: 11 },
      { x: 300, z: 0, node: 3 },
    ]);
    const corners = findCorners(buildRoadNetwork({ elements: [west, ...elements.slice(1)] }, AREA), NONE);
    expect(corners).toHaveLength(1);
    expect(corners[0].x).toBeCloseTo(15, 0);
    expect(corners[0].reachM).toBeGreaterThan(15 + tuning.corners.reachMarginM);
  });

  test("unnamed streets, alleys for deliveries and street ends don't count", () => {
    for (const { nodeId, streets } of findCorners(hill, NONE)) {
      const names = new Set(hill.nodes[nodeId].edges.map((id) => hill.edges[id].name));
      expect(streets.every((street) => street !== "" && names.has(street))).toBe(true);
      expect(hill.nodes[nodeId].edges.length).toBeGreaterThanOrEqual(tuning.corners.leastArms);
    }
  });
});

describe("planning a rush", () => {
  test("the same seed gives the same corners, and another seed gives others", () => {
    expect(namesOf(planOnHill())).toEqual(namesOf(planOnHill()));
    expect(namesOf(planOnHill({ seed: 8 }))).not.toEqual(namesOf(planOnHill()));
  });

  test("every corner can be driven to from the one before, and none repeats too soon", () => {
    const { route, plan } = planOnHill();
    expect(plan.legs).toHaveLength(tuning.chain.count);
    const spots = route.gates.map((gate) => ({ edgeId: gate.edgeId, s: hill.edges[gate.edgeId].line.nearest(gate).s }));
    plan.legs.forEach(({ metres }, i) => {
      const shortest = new DistanceField(hill, spots[i + 1], NONE).from(spots[i]);
      expect(shortest).toBeLessThan(metres + 60);
    });
    const names = namesOf(planOnHill());
    names.forEach((name, i) => expect(names.slice(Math.max(0, i - 5), i)).not.toContain(name));
  });

  test("stays off closed streets", () => {
    const open = planOnHill();
    const closedEdges = new Set(open.route.edgeIds.slice(10, 40));
    const { route } = planOnHill({ closedEdges });
    expect(route.edgeIds.some((id) => closedEdges.has(id))).toBe(false);
  });

  test("starts at the start marker, unless its street is closed", () => {
    const start = snapToRoad(hill, { x: 200, z: 100 }) as Anchor;
    const [first] = planOnHill({ start }).route.line.points;
    expect(Math.hypot(first.x - start.x, first.z - start.z)).toBeLessThan(1);
    const [other] = planOnHill({ start, closedEdges: new Set([start.edgeId]) }).route.line.points;
    expect(Math.hypot(other.x - start.x, other.z - start.z)).toBeGreaterThan(10);
  });

  test("corners get farther away while time gets tighter", () => {
    const { legs } = planOnHill({ speed: "street" }).plan;
    const mean = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length;
    const pace = (part: typeof legs) => mean(part.map(({ metres, seconds }) => metres / seconds));
    expect(mean(legs.slice(-8).map(({ metres }) => metres))).toBeGreaterThan(mean(legs.slice(0, 4).map(({ metres }) => metres)));
    expect(pace(legs.slice(-8))).toBeGreaterThan(pace(legs.slice(0, 4)) * 2);
  });

  test("an area without named corners has no rush", () => {
    const street = way(1, { highway: "residential", name: "Only Street" }, [{ x: -300, z: 0, node: 1 }, { x: 300, z: 0, node: 2 }]);
    expect(planRush(buildRoadNetwork({ elements: [street] }, AREA), { speed: "street", traffic: "light", seed: 1, closedEdges: NONE })).toBeUndefined();
  });
});

describe("the time allowance", () => {
  const PACE = { speed: "fast", traffic: "light" } as const;
  const leg = { metres: 800, turns: 2 };

  test("grows with distance and turns, and shrinks with speed", () => {
    expect(parSeconds({ ...leg, metres: 1600 }, "fast")).toBeGreaterThan(parSeconds(leg, "fast"));
    expect(parSeconds({ ...leg, turns: 4 }, "fast")).toBeGreaterThan(parSeconds(leg, "fast"));
    expect(parSeconds(leg, "extreme")).toBeLessThan(parSeconds(leg, "street"));
  });

  test("tightens corner by corner, then holds", () => {
    const { first, last, tightenedAfter } = tuning.clock.slack;
    expect(slackAt(0)).toBe(first);
    expect(slackAt(tightenedAfter + 5)).toBeCloseTo(last);
    expect(legSeconds(leg, 1, PACE)).toBeGreaterThan(legSeconds(leg, 8, PACE));
  });

  test("is larger in heavy traffic", () => {
    expect(legSeconds(leg, 3, { ...PACE, traffic: "heavy" })).toBeGreaterThan(legSeconds(leg, 3, PACE));
  });
});
