import { describe, expect, test } from "bun:test";
import { planRoute, snapToRoad } from "../../src/course/planner";
import { planRush } from "../../src/course/rush-chain";
import { facingAlong, headingTowards, startPoseOf } from "../../src/course/start-pose";
import type { Anchor, CourseDraft, Heading } from "../../src/course/types";
import { buildRoadNetwork } from "../../src/world/road-network";
import { AREA, crossroads, way } from "../flat-world";
import { loadRussianHillNetwork } from "../russian-hill";

const block = way(3, { highway: "residential", name: "Block" }, [[-300, 0, 2], [-300, 300, 6], [0, 300, 5]].map(([x, z, node]) => ({ x, z, node })));
const network = buildRoadNetwork(crossroads([block]), AREA);
const at = (x: number, z: number) => snapToRoad(network, { x, z }) as Anchor;
const BASE: CourseDraft = { isCircuit: false, isOpen: false, usesStops: true, laps: 1, stops: [], closedEdges: new Set() };

function facingOf(draft: Partial<CourseDraft>): number {
  const whole = { ...BASE, ...draft };
  const { route, problem } = planRoute(network, whole);
  if (!route) throw new Error(problem);
  return startPoseOf(network, whole, route).facing;
}

test("a direction along a street and a compass heading turn into each other", () => {
  const east = { dirX: 1, dirZ: 0 };
  expect(facingAlong(east)).toBeCloseTo(Math.PI / 2);
  expect(facingAlong(east, -1)).toBeCloseTo(-Math.PI / 2);
  for (const heading of [1, -1] as const) expect(headingTowards(east, facingAlong(east, heading))).toBe(heading);
});

describe("which way a course starts", () => {
  const kinds: [string, Partial<CourseDraft>][] = [
    ["a free drive", { isFree: true, isOpen: true, start: at(-150, 0) }],
    ["a marked route", { start: at(-150, 0), finish: at(0, -250) }],
    ["an open race", { isOpen: true, start: at(-150, 0), finish: at(0, -250) }],
    ["a circuit", { isCircuit: true, start: at(-150, 0), stops: [at(-150, 300)] }],
  ];

  test.each(kinds)("%s leaves in the direction you pick", (_, draft) => {
    const facings = ([1, -1] as const).map((startHeading: Heading) => facingOf({ ...draft, startHeading }));
    expect(Math.cos(facings[0] - facings[1])).toBeCloseTo(-1);
    expect(facings.some((facing) => Math.abs(facing - facingOf(draft)) < 0.01)).toBe(true);
  });

  test("a race that has to turn back still ends at the finish", () => {
    const finish = at(100, 0);
    const { route } = planRoute(network, { ...BASE, start: at(-150, 0), finish, startHeading: headingAt(-150, 0, -Math.PI / 2) });
    expect(route!.gates.at(-1)).toMatchObject({ x: expect.closeTo(finish.x, -1), z: expect.closeTo(finish.z, -1) });
    expect(route!.raceLength).toBeGreaterThan(400);
  });

  test("Street Rush leaves in the direction you pick", async () => {
    const hill = await loadRussianHillNetwork();
    const start = snapToRoad(hill, { x: 0, z: 0 }) as Anchor;
    const { dirX, dirZ } = hill.edges[start.edgeId].line.at(start.s);
    for (const startHeading of [1, -1] as const) {
      const course = planRush(hill, { speed: "fast", traffic: "light", seed: 7, closedEdges: new Set(), start, startHeading })!;
      const pose = startPoseOf(hill, course.draft, course.route);
      expect(Math.cos(pose.facing - facingAlong({ dirX, dirZ }, startHeading))).toBeGreaterThan(0.9);
    }
  });
});

function headingAt(x: number, z: number, facing: number): Heading {
  const { edgeId, s } = at(x, z);
  return headingTowards(network.edges[edgeId].line.at(s), facing);
}
