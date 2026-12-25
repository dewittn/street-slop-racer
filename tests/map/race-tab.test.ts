import { beforeEach, describe, expect, test } from "bun:test";
import { CourseStore } from "../../src/course/course-store";
import { DerbyScores } from "../../src/course/derby-scores";
import { snapToRoad } from "../../src/course/planner";
import { RushScores } from "../../src/course/rush-scores";
import type { Anchor, RaceSetup } from "../../src/course/types";
import { SettingsStore } from "../../src/settings/settings-store";
import { bestLine } from "../../src/ui/map/best-line";
import type { Tool } from "../../src/ui/map/course-editor";
import { CourseSession } from "../../src/ui/map/course-session";
import { buildRoadNetwork } from "../../src/world/road-network";
import { AREA, crossroads } from "../flat-world";
import { MemoryStorage } from "../memory-storage";

const network = buildRoadNetwork(crossroads(), AREA);
const SETUP: RaceSetup = { traffic: "light", speed: "street", rivals: 3, carId: "comet" };
const isOpposite = (a: number, b: number) => Math.cos(a - b) < -0.99;

let session: CourseSession;

function place(tool: Tool, x: number, z: number): void {
  session.editor.pickTool(tool);
  session.editor.place(snapToRoad(network, { x, z }) as Anchor, 10);
}

beforeEach(() => {
  session = new CourseSession({ area: AREA, network, settings: new SettingsStore(new MemoryStorage(), "de-DE"), onChange: () => undefined });
});

describe("where a game without a course starts", () => {
  test("on a main street while nothing is marked", () => {
    expect(network.edges[session.runEditor.start!.edgeId].name).toBe("North Street");
  });

  test("at the course's start marker, even when the course isn't finished", () => {
    place("start", -250, 0);
    expect(session.editor.start).toBeUndefined();
    expect(session.runEditor.start).toMatchObject({ x: expect.closeTo(-250), z: expect.closeTo(0) });
  });

  test("facing the way the course does, with the same streets closed", () => {
    place("start", -250, 0);
    place("finish", 0, 280);
    session.editor.turnStart();
    session.editor.toggleClosure(1);
    expect(session.runEditor.start?.facing).toBeCloseTo(session.editor.start!.facing);
    expect([...session.runEditor.draft.closedEdges]).toEqual([1]);
  });

  test("a start of its own leaves the course as it was", () => {
    place("start", -250, 0);
    place("finish", 0, 280);
    session.save(new CourseStore(new MemoryStorage()), SETUP);
    const usual = session.editor.start!;
    session.runEditor.place(snapToRoad(network, { x: 0, z: -200 }) as Anchor, 10);
    session.runEditor.turnStart();
    expect(session.runEditor.start).toMatchObject({ x: expect.closeTo(0), z: expect.closeTo(-200) });
    expect(session.editor.start).toEqual(usual);
    expect(session.isSaved).toBe(true);
    place("start", -100, 0);
    expect(session.runEditor.start).toMatchObject({ z: expect.closeTo(-200) });
  });

  test("turning around turns the car on the spot", () => {
    place("start", -250, 0);
    const usual = session.runEditor.start!;
    session.runEditor.turnStart();
    expect(isOpposite(session.runEditor.start!.facing, usual.facing)).toBe(true);
    session.runEditor.turnStart();
    expect(session.runEditor.start!.facing).toBeCloseTo(usual.facing);
  });

  test("undoing your own start goes back to following the course", () => {
    session.runEditor.place(snapToRoad(network, { x: 0, z: -200 }) as Anchor, 10);
    session.runEditor.undo();
    place("start", -250, 0);
    expect(session.runEditor.start).toMatchObject({ x: expect.closeTo(-250) });
  });

  test("nowhere when every street is closed", () => {
    for (const { id } of network.edges) session.runEditor.toggleClosure(id);
    expect(session.runEditor.start).toBeUndefined();
  });

  test("only a start and closed streets can be picked", () => {
    const tools: Tool[] = ["start", "checkpoint", "finish", "erase"];
    expect(tools.filter((tool) => session.runEditor.allows(tool))).toEqual(["start", "erase"]);
  });
});

describe("the best result on the sign", () => {
  const storage = new MemoryStorage();
  const scores = { store: new CourseStore(storage), rushScores: new RushScores(storage), derbyScores: new DerbyScores(storage) };

  test("is your time on this course, in the style you're racing", () => {
    place("start", -250, 0);
    place("finish", 0, 280);
    expect(bestLine("race", session, SETUP, scores)).toBeUndefined();
    const { id } = session.save(scores.store, SETUP);
    expect(bestLine("race", session, SETUP, scores)).toBeUndefined();
    scores.store.recordResult(id, { seconds: 58.3, traffic: "light", speed: "street", rules: "route" });
    expect(bestLine("race", session, SETUP, scores)).toBe("Best here: 0:58.3");
    expect(bestLine("race", session, { ...SETUP, speed: "fast" }, scores)).toBeUndefined();
  });

  test("is your score in the area for the other games, and a free drive has none", () => {
    scores.derbyScores.record(AREA, SETUP, { cars: 1 });
    expect(bestLine("derby", session, SETUP, scores)).toBe("Best here: 1 car");
    scores.rushScores.record(AREA, SETUP, { points: 900, corners: 4 });
    expect(bestLine("rush", session, SETUP, scores)).toBe("Best here: 900 points, 4 corners");
    expect(bestLine("free", session, SETUP, scores)).toBeUndefined();
  });
});
