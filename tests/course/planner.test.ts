import { describe, expect, test } from "bun:test";
import { planRoute, snapToRoad, wrapRouteS } from "../../src/course/planner";
import type { Anchor, CourseDraft } from "../../src/course/types";
import { buildRoadNetwork } from "../../src/world/road-network";
import { AREA, crossroads, way } from "../flat-world";

const network = buildRoadNetwork(
  crossroads([
    way(3, { highway: "residential", name: "Ring Road" }, [
      { x: 300, z: 0, node: 3 },
      { x: 300, z: 300, node: 6 },
      { x: 0, z: 300, node: 5 },
    ]),
  ]),
  AREA,
);
const at = (x: number, z: number) => snapToRoad(network, { x, z }) as Anchor;
const draft = (changes: Partial<CourseDraft>): CourseDraft => ({
  isCircuit: false,
  isOpen: false,
  usesStops: true,
  laps: 1,
  stops: [],
  closedEdges: new Set(),
  ...changes,
});

describe("snapToRoad", () => {
  test("lands on the street", () => expect(at(50, 9).z).toBeCloseTo(0, 6));
  test("gives up when no street is close", () => expect(snapToRoad(network, { x: 150, z: -150 })).toBeUndefined());
});

describe("planRoute", () => {
  test("says what is missing", () => {
    expect(planRoute(network, draft({})).problem).toBe("needs-start");
    expect(planRoute(network, draft({ start: at(-200, 0) })).problem).toBe("needs-finish");
    expect(planRoute(network, draft({ start: at(-200, 0), isCircuit: true })).problem).toBe("needs-stop");
    expect(planRoute(network, draft({ start: at(-200, 0), finish: at(-100, 0) })).problem).toBe("too-short");
  });

  test("takes the short way, and another way when that street is closed", () => {
    const course = { start: at(-250, 0), finish: at(0, 200) };
    const direct = planRoute(network, draft(course)).route;
    expect(direct?.line.length).toBeGreaterThan(435);
    expect(direct?.line.length).toBeLessThan(451);
    const closedEdges = new Set([network.edges.find((edge) => edge.name === "North Street" && edge.line.at(edge.line.length).z > 1)?.id ?? -1]);
    expect(planRoute(network, draft({ ...course, closedEdges })).problem).toBe("no-path");
    const aroundTheRing = planRoute(network, draft({ start: at(-250, 0), finish: at(150, 300), closedEdges })).route;
    expect(aroundTheRing?.line.length).toBeCloseTo(1000, -2);
  });

  test("orders gates from start to finish and marks the corner", () => {
    const route = planRoute(network, draft({ start: at(-250, 0), finish: at(0, 280) })).route;
    expect(route?.gates[0].kind).toBe("start");
    expect(route?.gates.at(-1)?.kind).toBe("finish");
    const positions = route?.gates.map((gate) => gate.s) ?? [];
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(route?.turns).toHaveLength(1);
    expect(route?.turns[0].direction).toBe("right");
  });

  test("an open course has only the gates that were placed", () => {
    const course = { start: at(-250, 0), stops: [at(150, 0)], finish: at(150, 300) };
    const open = planRoute(network, draft({ ...course, isOpen: true })).route;
    const kinds = open?.gates.map(({ kind }) => kind);
    expect(kinds).toEqual(["start", "checkpoint", "finish"]);
    expect(open?.gates[1].x).toBeCloseTo(150, 0);
    expect(open?.turns).toEqual([]);
    expect(planRoute(network, draft(course)).route?.gates.length).toBeGreaterThan(3);
  });

  test("a circuit closes on itself without turning back", () => {
    const route = planRoute(network, draft({ isCircuit: true, laps: 3, start: at(100, 0), stops: [at(300, 150), at(150, 300)] })).route;
    if (!route) throw new Error("expected a route");
    expect(route.line.length).toBeGreaterThan(1100);
    expect(route.line.length).toBeLessThan(1250);
    expect(route.raceLength).toBeCloseTo(route.lapLength * 3, 6);
    expect(route.turns.every((turn) => Math.abs(turn.angle) < 2.6)).toBe(true);
    expect(wrapRouteS(route, route.line.length + 5)).toBeCloseTo(5, 6);
    expect(wrapRouteS(route, -5)).toBeCloseTo(route.line.length - 5, 6);
  });
});
