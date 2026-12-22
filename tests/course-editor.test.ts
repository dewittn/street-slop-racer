import { beforeEach, describe, expect, test } from "bun:test";
import type { SavedCourse } from "../src/course/course-store";
import { snapToRoad } from "../src/course/planner";
import type { Anchor, RaceSetup } from "../src/course/types";
import { CourseEditor, emptyDraft, type Tool } from "../src/ui/map/course-editor";
import { CourseSession } from "../src/ui/map/course-session";
import { toCourseDetails } from "../src/ui/map/saved-draft";
import { buildRoadNetwork } from "../src/world/road-network";
import { AREA, crossroads } from "./flat-world";
import { SettingsStore } from "../src/settings/settings-store";
import { MemoryStorage } from "./memory-storage";

const network = buildRoadNetwork(crossroads(), AREA);
const START = at(-250, 0);
const FINISH = at(0, 280);
const ON_THE_WAY = at(-100, 0);
const SETUP: RaceSetup = { traffic: "light", speed: "street", rivals: 3, carId: "comet" };

let editor: CourseEditor;
let changes: number;

function at(x: number, z: number): Anchor {
  return snapToRoad(network, { x, z }) as Anchor;
}

function place(tool: Tool, anchor: Anchor): void {
  editor.pickTool(tool);
  editor.place(anchor, 10);
}

beforeEach(() => {
  changes = 0;
  editor = new CourseEditor(network, emptyDraft(), () => changes++);
});

describe("course type", () => {
  test("a new course runs point to point", () => {
    expect(editor.shape).toBe("sprint");
    expect(editor.draft).toMatchObject({ isCircuit: false, isOpen: false });
  });

  test("open and circuit are never both on", () => {
    editor.setShape("open");
    expect(editor.draft).toMatchObject({ isCircuit: false, isOpen: true });
    editor.setShape("circuit");
    expect(editor.draft).toMatchObject({ isCircuit: true, isOpen: false });
    editor.setShape("open");
    expect(editor.draft).toMatchObject({ isCircuit: false, isOpen: true });
    editor.setShape("sprint");
    expect(editor.draft).toMatchObject({ isCircuit: false, isOpen: false });
  });

  test("picking the type it already has changes nothing", () => {
    editor.setShape("sprint");
    expect(changes).toBe(0);
    expect(editor.canUndo).toBe(false);
  });

  test("an open course keeps the markers and plans an open route", () => {
    place("start", START);
    place("finish", FINISH);
    place("checkpoint", ON_THE_WAY);
    editor.setShape("open");
    expect(editor.markers.map(({ ref }) => ref.kind)).toEqual(["start", "checkpoint", "finish"]);
    expect(editor.plan.route).toMatchObject({ isOpen: true, isCircuit: false, turns: [] });
    expect(editor.plan.route?.gates.map(({ kind }) => kind)).toEqual(["start", "checkpoint", "finish"]);
  });

  test("a circuit hides the finish and an open course brings it back", () => {
    place("start", START);
    place("finish", FINISH);
    editor.setShape("circuit");
    expect(editor.draft.finish).toBeUndefined();
    expect(editor.plan.problem).toBe("needs-stop");
    editor.setShape("open");
    expect(editor.draft.finish).toEqual(FINISH);
    expect(editor.plan.route?.isOpen).toBe(true);
  });
});

describe("tools", () => {
  test("an open course asks for a start, then a finish, then checkpoints", () => {
    editor.setShape("open");
    expect(editor.tool).toBe("start");
    editor.place(START, 10);
    expect(editor.tool).toBe("finish");
    editor.place(FINISH, 10);
    expect(editor.tool).toBe("checkpoint");
  });

  test("the finish tool works on an open course but not on a circuit", () => {
    editor.setShape("circuit");
    editor.pickTool("finish");
    expect(editor.tool).toBe("start");
    editor.setShape("open");
    editor.pickTool("finish");
    expect(editor.tool).toBe("finish");
  });

  test("changing the type keeps the erase tool", () => {
    editor.pickTool("erase");
    editor.setShape("open");
    expect(editor.tool).toBe("erase");
  });
});

describe("undo", () => {
  test("takes back a change of type in one step and leaves the markers", () => {
    place("start", START);
    place("finish", FINISH);
    editor.setShape("open");
    editor.setShape("circuit");
    editor.undo();
    expect(editor.shape).toBe("open");
    expect(editor.draft.finish).toEqual(FINISH);
    editor.undo();
    expect(editor.shape).toBe("sprint");
    expect(editor.plan.route?.isOpen).toBe(false);
  });

  test("takes back a marker placed on an open course and stays open", () => {
    editor.setShape("open");
    place("start", START);
    place("finish", FINISH);
    editor.undo();
    expect(editor.draft.finish).toBeUndefined();
    expect(editor.plan.problem).toBe("needs-finish");
    expect(editor.shape).toBe("open");
  });

  test("takes back a drag on an open course in one step", () => {
    editor.setShape("open");
    place("start", START);
    place("finish", FINISH);
    editor.beginMove();
    editor.move({ kind: "finish" }, at(0, 200));
    editor.move({ kind: "finish" }, at(0, 150));
    editor.undo();
    expect(editor.draft.finish).toEqual(FINISH);
  });

  test("a closed street blocks an open course until it is undone", () => {
    editor.setShape("open");
    place("start", START);
    place("finish", FINISH);
    editor.toggleClosure(FINISH.edgeId);
    expect(editor.plan.problem).toBe("no-path");
    editor.undo();
    expect(editor.plan.route?.isOpen).toBe(true);
  });

  test("clearing a course keeps its type", () => {
    editor.setShape("open");
    place("start", START);
    editor.clear();
    expect(editor.isEmpty).toBe(true);
    expect(editor.shape).toBe("open");
  });
});

describe("switching a saved course between point to point and open", () => {
  function openSession(name: string): CourseSession {
    place("start", START);
    place("finish", FINISH);
    const { draft, plan } = editor;
    if (!plan.route) throw new Error("expected a route");
    const details = toCourseDetails({ name, area: AREA, network, draft, route: plan.route, setup: SETUP });
    const course: SavedCourse = { ...details, id: "saved", savedAt: "2026-01-01", bestTimes: {}, openTimes: {} };
    return new CourseSession({ area: AREA, network, setup: SETUP, settings: new SettingsStore(new MemoryStorage(), "de-DE"), course, onChange: () => undefined });
  }

  test("a street name follows the type, and switching back is saved again", () => {
    const session = openSession("West St to North St");
    expect(session.isSaved).toBe(true);
    session.editor.setShape("open");
    expect(session.name).toBe("West St to North St dash");
    expect(session.isSaved).toBe(false);
    session.editor.setShape("sprint");
    expect(session.name).toBe("West St to North St");
    expect(session.isSaved).toBe(true);
  });

  test("a name someone typed stays, but the change still has to be saved", () => {
    const session = openSession("The long way down");
    session.editor.setShape("open");
    expect(session.name).toBe("The long way down");
    expect(session.isSaved).toBe(false);
  });

  test("the sign gives the shortest way without turns or a U-turn warning", () => {
    const session = openSession("The long way down");
    expect(session.sign.detail).toContain("turn");
    session.editor.setShape("open");
    expect(session.sign.detail).toMatch(/^\d+ m by the shortest way$/);
    expect(session.doublesBackOn).toBeUndefined();
  });
});
