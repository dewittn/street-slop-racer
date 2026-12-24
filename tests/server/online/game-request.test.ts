import { beforeAll, describe, expect, test } from "bun:test";
import appText from "../../../config/text/app.json";
import onlineText from "../../../config/text/online.json";
import rushText from "../../../config/text/rush.json";
import { areaOf, requestFor } from "../../../server/online/game-request";
import type { SavedCourse } from "../../../src/course/course-store";
import { GRID_DEPTH_M } from "../../../src/course/planner";
import type { RunId } from "../../../src/course/types";
import type { RunStreets } from "../../../src/online/protocol";
import type { City } from "../../../src/world/city";
import { buildRoadNetwork } from "../../../src/world/road-network";
import { AREA, way } from "../../flat-world";
import { loadRussianHill } from "../../russian-hill";
import { hillCourseToSend, RULES, runCall } from "./room-parts";

const { noStart } = appText.problems;
let city: City;
let course: SavedCourse;

beforeAll(async () => {
  city = await loadRussianHill();
  course = hillCourseToSend(city);
});

const plan = (game: RunId, changes: Partial<RunStreets> = {}, seed = 5) => requestFor(runCall(city, game, changes, seed), city.network);

describe("what the server makes of the host's choice", () => {
  test("a race follows the saved course", () => {
    const call = { type: "race", course, rules: RULES } as const;
    expect(areaOf(call)).toEqual(course.area);
    expect(requestFor(call, city.network)).toMatchObject({ courseName: course.name, rules: "route", setup: course.setup, route: { isOpen: false } });
  });

  test("a race whose markers lost their street says so", () => {
    const lost = { ...course, start: { x: 9000, z: 9000 } };
    expect(() => requestFor({ type: "race", course: lost, rules: RULES }, city.network)).toThrow(onlineText.problems.noRoute);
  });

  test.each(["derby", "free"] as const)("a %s starts with room for everyone behind the line", (game) => {
    const { route, setup } = plan(game);
    expect(route.isFree).toBe(true);
    expect(route.isDerby ?? false).toBe(game === "derby");
    expect(route.startS).toBeGreaterThanOrEqual(GRID_DEPTH_M);
    expect(setup.rivals).toBe(0);
  });

  test("a derby always has traffic to hit", () => {
    expect(plan("derby").setup.traffic).not.toBe("none");
  });

  test("the same seed gives everyone the same corners, another one new corners", () => {
    const corners = (seed: number) => plan("rush", {}, seed).route.gates.map(({ x, z }) => [x, z]);
    expect(corners(5)).toEqual(corners(5));
    expect(corners(5)).not.toEqual(corners(6));
    expect(plan("rush").rush!.legs.length).toBeGreaterThan(1);
  });

  test("the start marker and closed streets come along", () => {
    const edge = city.network.edges.find(({ line, name }) => name !== "" && line.length > 90)!;
    const start = { ...edge.line.at(60), edgeId: edge.id, s: 60 };
    const { route } = plan("free", { start, startHeading: 1 });
    expect(route.line.at(route.startS)).toMatchObject({ x: expect.closeTo(start.x), z: expect.closeTo(start.z) });
    expect(() => plan("free", { start, closedEdges: [edge.id] })).toThrow(noStart);
  });

  test("a start on a street this map doesn't have is refused", () => {
    expect(() => plan("free", { start: { x: 0, z: 0, edgeId: 1e6, s: 0 } })).toThrow(noStart);
  });

  test("a rush without corners says what's missing", () => {
    const lane = way(1, { highway: "service" }, [{ x: 0, z: 0, node: 1 }, { x: 300, z: 0, node: 2 }]);
    expect(() => requestFor(runCall(city, "rush"), buildRoadNetwork({ elements: [lane] }, AREA))).toThrow(rushText.problems.noCorners);
  });
});
