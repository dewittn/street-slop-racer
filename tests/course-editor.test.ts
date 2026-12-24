import { beforeEach, describe, expect, test } from "bun:test";
import { CourseStore, type SavedCourse } from "../src/course/course-store";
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

describe("which way the car faces", () => {
  const facing = () => editor.start!.facing;
  const isOpposite = (a: number, b: number) => Math.cos(a - b) < -0.99;

  test("turning around flips it, and doing it twice goes back to the usual way", () => {
    editor.setShape("free");
    place("start", START);
    const usual = facing();
    editor.turnStart();
    expect(isOpposite(facing(), usual)).toBe(true);
    expect(editor.draft.startHeading).toBeDefined();
    editor.turnStart();
    expect(facing()).toBeCloseTo(usual);
    expect(editor.draft.startHeading).toBeUndefined();
    editor.undo();
    expect(isOpposite(facing(), usual)).toBe(true);
  });

  test("a free drive without a marker can be turned too, and stays where it was", () => {
    editor.setShape("free");
    const { x, z, facing: before } = editor.start!;
    editor.turnStart();
    expect(editor.start).toMatchObject({ x: expect.closeTo(x), z: expect.closeTo(z) });
    expect(isOpposite(facing(), before)).toBe(true);
  });

  test("there is nothing to turn before a course has a route", () => {
    expect(editor.start).toBeUndefined();
    editor.turnStart();
    expect(changes).toBe(0);
  });

  test("a new start marker goes back to the usual way, a dragged one keeps yours", () => {
    editor.setShape("free");
    place("start", START);
    editor.turnStart();
    const turned = facing();
    editor.move({ kind: "start" }, at(-200, 0));
    expect(facing()).toBeCloseTo(turned);
    place("start", START);
    expect(editor.draft.startHeading).toBeUndefined();
  });

  test("a saved course opens facing the same way, and turning it has to be saved", () => {
    const store = new CourseStore(new MemoryStorage());
    const settings = new SettingsStore(new MemoryStorage(), "en-US");
    const openSession = (course?: SavedCourse) => new CourseSession({ area: AREA, network, setup: SETUP, settings, course, onChange: () => undefined });
    const first = openSession();
    first.editor.setShape("free");
    first.editor.pickTool("start");
    first.editor.place(START, 10);
    first.save(store);
    first.editor.turnStart();
    expect(first.isSaved).toBe(false);
    first.save(store);

    const second = openSession(store.list()[0]);
    expect(second.isSaved).toBe(true);
    expect(second.editor.start!.facing).toBeCloseTo(first.editor.start!.facing);
    second.editor.turnStart();
    expect(second.isSaved).toBe(false);
  });
});

describe("checkpoints on an open course", () => {
  const OFF_THE_WAY = at(250, 0);

  beforeEach(() => {
    editor.setShape("open");
    place("start", START);
    place("finish", FINISH);
    place("checkpoint", OFF_THE_WAY);
  });

  const skipped = () => editor.markers.map(({ isSkipped }) => isSkipped);
  const lengthOf = () => editor.plan.route?.lapLength ?? 0;

  test("turning them off races straight to the finish and keeps them on the map", () => {
    const longWay = lengthOf();
    expect(editor.rules).toBe("open");
    editor.setUsesStops(false);
    expect(editor.rules).toBe("direct");
    expect(editor.raced.stops).toEqual([]);
    expect(editor.plan.route?.gates.map(({ kind }) => kind)).toEqual(["start", "finish"]);
    expect(lengthOf()).toBeLessThan(longWay);
    expect(editor.draft.stops).toEqual([OFF_THE_WAY]);
    expect(skipped()).toEqual([false, true, false]);
  });

  test("turning them on again, or undoing, brings the same course back", () => {
    const longWay = lengthOf();
    editor.setUsesStops(false);
    editor.setUsesStops(true);
    expect(editor.raced.stops).toEqual([OFF_THE_WAY]);
    expect(lengthOf()).toBe(longWay);
    editor.undo();
    expect(editor.rules).toBe("direct");
    editor.undo();
    expect(editor.rules).toBe("open");
    expect(skipped()).toEqual([false, false, false]);
  });

  test("placing a new one turns them on, and one undo takes both back", () => {
    editor.setUsesStops(false);
    place("checkpoint", ON_THE_WAY);
    expect(editor.rules).toBe("open");
    expect(editor.raced.stops).toEqual([ON_THE_WAY, OFF_THE_WAY]);
    editor.undo();
    expect(editor.rules).toBe("direct");
    expect(editor.draft.stops).toEqual([OFF_THE_WAY]);
  });

  test("a marked route always uses them, and open remembers they were off", () => {
    editor.setUsesStops(false);
    editor.setShape("sprint");
    expect(editor.rules).toBe("route");
    expect(editor.raced.stops).toEqual([OFF_THE_WAY]);
    editor.setShape("open");
    expect(editor.rules).toBe("direct");
  });

  test("without any placed there is nothing to turn off", () => {
    editor.remove({ kind: "checkpoint", index: 0 });
    editor.setUsesStops(false);
    expect(editor.rules).toBe("open");
  });

  test("a saved course opens with them still off and still there", () => {
    const store = new CourseStore(new MemoryStorage());
    const settings = new SettingsStore(new MemoryStorage(), "de-DE");
    const openSession = (course?: SavedCourse) => new CourseSession({ area: AREA, network, setup: SETUP, settings, course, onChange: () => undefined });
    const first = openSession();
    first.editor.setShape("open");
    for (const [tool, anchor] of [["start", START], ["finish", FINISH], ["checkpoint", OFF_THE_WAY]] as const) {
      first.editor.pickTool(tool);
      first.editor.place(anchor, 10);
    }
    const withStops = first.save(store);
    first.editor.setUsesStops(false);
    expect(first.isSaved).toBe(false);
    expect(first.save(store).id).toBe(withStops.id);
    expect(first.isSaved).toBe(true);

    const second = openSession(store.list()[0]);
    expect(store.list()).toHaveLength(1);
    expect(second.editor.rules).toBe("direct");
    second.editor.setUsesStops(true);
    expect(second.editor.raced.stops).toHaveLength(1);
    expect(second.editor.plan.route?.lapLength).toBeCloseTo(withStops.raceLength, 3);
  });
});

describe("switching a saved course between point to point and open", () => {
  function openSession(name: string): CourseSession {
    place("start", START);
    place("finish", FINISH);
    const { draft, plan } = editor;
    if (!plan.route) throw new Error("expected a route");
    const details = toCourseDetails({ name, area: AREA, network, draft, route: plan.route, setup: SETUP });
    const course: SavedCourse = { ...details, id: "saved", savedAt: "2026-01-01", bestTimes: {}, openTimes: {}, directTimes: {} };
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
