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
    expect(network.edges[session.runStart!.edgeId].name).toBe("North Street");
  });

  test("at the start marker, even when the course isn't finished", () => {
    place("start", -250, 0);
    expect(session.editor.start).toBeUndefined();
    expect(session.runStart).toMatchObject({ x: expect.closeTo(-250), z: expect.closeTo(0) });
  });

  test("facing the way the course does", () => {
    place("start", -250, 0);
    place("finish", 0, 280);
    session.editor.turnStart();
    expect(session.runStart).toEqual(session.editor.start!);
  });

  test("turning around for a game leaves the course as it was", () => {
    place("start", -250, 0);
    place("finish", 0, 280);
    session.save(new CourseStore(new MemoryStorage()), SETUP);
    const usual = session.runStart!;
    session.turnRun();
    expect(isOpposite(session.runStart!.facing, usual.facing)).toBe(true);
    expect(session.runStart!.heading).toBe(usual.heading === 1 ? -1 : 1);
    expect(session.editor.start).toEqual(usual);
    expect(session.isSaved).toBe(true);
    session.turnRun();
    expect(session.runStart).toEqual(usual);
  });

  test("nowhere when every street is closed", () => {
    for (const { id } of network.edges) session.editor.toggleClosure(id);
    expect(session.runStart).toBeUndefined();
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
