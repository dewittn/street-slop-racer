import { beforeAll, describe, expect, test } from "bun:test";
import { planFreeDrive, requestFreeDrive } from "../../src/course/free-drive";
import { planRoute, snapToRoad } from "../../src/course/planner";
import type { Anchor, CourseDraft, Route } from "../../src/course/types";
import { buildRoadNetwork, type RoadNetwork } from "../../src/world/road-network";
import { AREA, crossroads, way } from "../flat-world";
import { loadRussianHillNetwork } from "../russian-hill";

const NOTHING_CLOSED = new Set<number>();
const small = buildRoadNetwork(crossroads(), AREA);

function planned(network: RoadNetwork, start?: Anchor, closedEdges: ReadonlySet<number> = NOTHING_CLOSED): Route {
  const { route, problem } = planFreeDrive(network, { start, closedEdges: new Set(closedEdges) });
  if (!route) throw new Error(problem);
  return route;
}

function streetOf(network: RoadNetwork, route: Route): string {
  return network.edges[route.gates[0].edgeId].name;
}

describe("a free drive without a start marker", () => {
  let hill: RoadNetwork;
  beforeAll(async () => {
    hill = await loadRussianHillNetwork();
  });

  test("begins on a main street near the middle", () => {
    const { gates: [start], edgeIds } = planned(hill);
    expect(hill.edges[edgeIds[0]].rank).toBeGreaterThanOrEqual(3);
    expect(Math.hypot(start.x, start.z)).toBeLessThan(hill.half * 0.6);
  });

  test("prefers the bigger street", () => {
    expect(streetOf(small, planned(small))).toBe("North Street");
  });

  test("moves to another street when that one is closed", () => {
    const main = small.edges.filter(({ name }) => name === "North Street").map(({ id }) => id);
    expect(streetOf(small, planned(small, undefined, new Set(main)))).toBe("West Street");
  });

  test("doesn't begin on a street that leads nowhere", () => {
    const island = way(9, { highway: "primary", name: "Island Road" }, [{ x: 20, z: 20, node: 90 }, { x: 60, z: 20, node: 91 }]);
    const network = buildRoadNetwork(crossroads([island]), AREA);
    expect(streetOf(network, planned(network))).toBe("North Street");
  });

  test("uses a street without a name when there is nothing else", () => {
    const only = way(1, { highway: "service" }, [{ x: 0, z: 0, node: 1 }, { x: 80, z: 0, node: 2 }]);
    expect(planned(buildRoadNetwork({ elements: [only] }, AREA)).isFree).toBe(true);
  });

  test("isn't possible when every street is closed", () => {
    expect(planFreeDrive(small, { closedEdges: new Set(small.edges.map(({ id }) => id)) })).toEqual({ problem: "no-path" });
  });
});

describe("a free drive with a start marker", () => {
  test("begins at the marker and faces the longer way", () => {
    const start = snapToRoad(small, { x: -250, z: 0 }) as Anchor;
    const { line, startS, gates } = planned(small, start);
    expect(line.at(startS)).toMatchObject({ x: expect.closeTo(-250), z: expect.closeTo(0) });
    expect(gates[0].dirX).toBeCloseTo(1);
  });

  test("faces the way you pick, even against a one-way street", () => {
    const start = snapToRoad(small, { x: -250, z: 0 }) as Anchor;
    const facing = ([1, -1] as const).map((startHeading) => planFreeDrive(small, { start, startHeading, closedEdges: new Set() }).route!);
    expect(facing.map(({ gates }) => Math.round(gates[0].dirX)).toSorted((a, b) => a - b)).toEqual([-1, 1]);
    for (const { line, startS } of facing) expect(line.at(startS)).toMatchObject({ x: expect.closeTo(-250), z: expect.closeTo(0) });
    const oneway = way(1, { highway: "primary", name: "One Way", oneway: "yes" }, [{ x: 300, z: 0, node: 1 }, { x: -300, z: 0, node: 2 }]);
    const network = buildRoadNetwork({ elements: [oneway] }, AREA);
    const against = { start: snapToRoad(network, { x: 0, z: 0 }), startHeading: -1 as const, closedEdges: new Set<number>() };
    expect(planFreeDrive(network, against).route!.gates[0].dirX).toBeCloseTo(1);
  });

  test("a marker on a closed street is reported", () => {
    const start = snapToRoad(small, { x: -250, z: 0 }) as Anchor;
    expect(planFreeDrive(small, { start, closedEdges: new Set([start.edgeId]) })).toEqual({ problem: "no-path" });
  });

  test("faces the way traffic goes on a one-way street", () => {
    const oneway = way(1, { highway: "primary", name: "One Way", oneway: "yes" }, [{ x: 300, z: 0, node: 1 }, { x: -300, z: 0, node: 2 }]);
    const network = buildRoadNetwork({ elements: [oneway] }, AREA);
    expect(planned(network, snapToRoad(network, { x: -250, z: 0 })).gates[0].dirX).toBeCloseTo(-1);
  });
});

test("the planner needs no markers for it, and ignores the ones other course types use", () => {
  const draft: CourseDraft = { isCircuit: false, isOpen: false, isFree: true, usesStops: true, laps: 2, stops: [], closedEdges: new Set() };
  expect(planRoute(small, draft).route).toMatchObject({ isFree: true, isOpen: true, turns: [], laps: 1 });
});

test("playing it needs only an open street, and leaves the rivals at home", () => {
  const choice = { area: AREA, network: small, setup: { traffic: "none", speed: "fast", rivals: 5, carId: "comet" } as const };
  const request = requestFreeDrive({ ...choice, closedEdges: NOTHING_CLOSED })!;
  expect(request).toMatchObject({ courseName: "Free drive", setup: { traffic: "none", speed: "fast", rivals: 0 }, route: { isFree: true } });
  expect(request.route.isDerby).toBeUndefined();
  expect(request.courseId).toBeUndefined();
  expect(requestFreeDrive({ ...choice, closedEdges: new Set(small.edges.map(({ id }) => id)) })).toBeUndefined();
});
