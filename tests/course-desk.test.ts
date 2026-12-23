import { beforeEach, describe, expect, test } from "bun:test";
import { CourseStore, type SavedCourse } from "../src/course/course-store";
import { snapToRoad } from "../src/course/planner";
import type { Anchor } from "../src/course/types";
import { SettingsStore } from "../src/settings/settings-store";
import { courseRows, type AreaCoursesHandlers } from "../src/ui/map/area-courses";
import { CourseDesk } from "../src/ui/map/course-desk";
import type { Tool } from "../src/ui/map/course-editor";
import type { CourseSession } from "../src/ui/map/course-session";
import { buildRoadNetwork } from "../src/world/road-network";
import { AREA, crossroads } from "./flat-world";
import { MemoryStorage } from "./memory-storage";

const network = buildRoadNetwork(crossroads(), AREA);
const square = { area: AREA, network };
const NUDGED = { ...AREA, lat: AREA.lat + 0.0005 };
const nothing: AreaCoursesHandlers = { onPickCourse: () => undefined, onPickUnsaved: () => undefined, onNewCourse: () => undefined };

let store: CourseStore;
let desk: CourseDesk;

function place(session: CourseSession, tool: Tool, x: number, z: number): void {
  session.editor.pickTool(tool);
  session.editor.place(snapToRoad(network, { x, z }) as Anchor, 10);
}

function drawCourse(session: CourseSession, finishZ = 280): CourseSession {
  place(session, "start", -250, 0);
  place(session, "finish", 0, finishZ);
  return session;
}

function savedCourse(finishZ: number): SavedCourse {
  return drawCourse(desk.start(square), finishZ).save(store);
}

function rows(): string[] {
  if (!desk.current) return [];
  const view = { current: desk.current, saved: store.list(), unsaved: desk.unsavedIn(AREA), units: "km" as const };
  return courseRows(view, nothing).map(({ name, note, isCurrent }) => `${isCurrent ? "* " : ""}${name}${note ? `, ${note}` : ""}`);
}

beforeEach(() => {
  store = new CourseStore(new MemoryStorage());
  desk = new CourseDesk(new SettingsStore(new MemoryStorage(), "de-DE"), () => undefined);
});

describe("switching between courses in an area", () => {
  test("a course that isn't saved waits until you come back, undo steps and all", () => {
    const first = drawCourse(desk.start(square));
    desk.start(square);
    expect(desk.unsavedIn(AREA)).toEqual([first]);
    desk.open(savedCourse(-280), network);
    expect(desk.resume(first).editor.canUndo).toBe(true);
    expect(first.editor.markers).toHaveLength(2);
  });

  test("a half-made course waits too, and so does one with only a name or a closed street", () => {
    place(desk.start(square), "start", -250, 0);
    desk.start(square).typedName = "Later";
    desk.start(square).editor.toggleClosure(0);
    desk.start(square);
    expect(desk.unsavedIn(AREA)).toHaveLength(3);
  });

  test("an empty course, or a saved one without changes, isn't kept", () => {
    const course = savedCourse(280);
    desk.open(course, network);
    desk.start(square);
    desk.start(square);
    expect(desk.unsavedIn(AREA)).toEqual([]);
    expect(rows()).toEqual(["* New course", "West St to North St, 490 m"]);
  });

  test("changes to a saved course are still there after opening another", () => {
    const [first, second] = [savedCourse(280), savedCourse(-280)];
    const session = desk.open(first, network);
    session.setup = { ...session.setup, traffic: "heavy" };
    desk.open(second, network);
    expect(desk.open(first, network)).toBe(session);
    expect(session.setup.traffic).toBe("heavy");
  });

  test("a saved course with a new layout becomes a course of its own", () => {
    const course = savedCourse(280);
    place(desk.open(course, network), "finish", 0, -200);
    expect(rows()).toEqual(["* West St to North St, Not saved", "West St to North St, 490 m"]);
    expect(desk.open(course, network).editor.draft.finish?.z).toBeCloseTo(280, 0);
    expect(desk.unsavedIn(AREA)).toHaveLength(1);
  });

  test("the list keeps its order while switching", () => {
    const [one, two] = [drawCourse(desk.start(square)), drawCourse(desk.start(square), -280)];
    const names = () => desk.unsavedIn(AREA).map((session) => session.editor.draft.finish?.z);
    const before = names();
    desk.resume(one);
    desk.resume(two);
    expect(names()).toEqual(before);
  });

  test("streets are shared by courses in the same square only", () => {
    desk.start(square);
    expect(desk.networkOf(AREA)).toBe(network);
    expect(desk.networkOf(NUDGED)).toBeUndefined();
  });

  test("unsaved work in one area doesn't show up in another, but in a nudged square it does", () => {
    drawCourse(desk.start(square));
    expect(desk.unsavedIn(NUDGED)).toHaveLength(1);
    expect(desk.unsavedIn({ ...AREA, lat: 41 })).toEqual([]);
  });

  test("a new course starts with the car and traffic picked last", () => {
    const first = desk.start(square);
    first.setup = { ...first.setup, carId: "vandal" };
    expect(desk.start(square).setup.carId).toBe("vandal");
  });
});

describe("naming", () => {
  test("two courses on the same streets get names you can tell apart", () => {
    const names = [280, 200, 240].map((finishZ) => savedCourse(finishZ).name);
    expect(names).toEqual(["West St to North St", "West St to North St 2", "West St to North St 3"]);
  });

  test("saving a numbered course again keeps its name", () => {
    savedCourse(280);
    const second = savedCourse(200);
    const session = desk.open(second, network);
    expect(session.hasUnsavedWork).toBe(false);
    session.setup = { ...session.setup, traffic: "heavy" };
    expect(session.save(store)).toMatchObject({ id: second.id, name: "West St to North St 2" });
  });

  test("a name someone typed is used as it is", () => {
    savedCourse(280);
    const session = drawCourse(desk.start(square), 200);
    session.typedName = "West St to North St";
    expect(session.save(store).name).toBe("West St to North St");
  });
});

describe("deleting and renaming", () => {
  test("deleting the open course leaves an empty one in the same area", () => {
    const course = savedCourse(280);
    desk.open(course, network);
    store.remove(course.id);
    desk.noteRemoved(course.id);
    expect(rows()).toEqual(["* New course"]);
    expect(desk.current?.network).toBe(network);
  });

  test("changes drawn on top of a deleted course are kept", () => {
    const course = savedCourse(280);
    place(desk.open(course, network), "finish", 0, -200);
    store.remove(course.id);
    desk.noteRemoved(course.id);
    expect(rows()).toEqual(["* West St to North St, Not saved"]);
  });

  test("renaming the open course renames it on the sign", () => {
    const course = savedCourse(280);
    desk.open(course, network);
    desk.noteRenamed(store.rename(course.id, "The long way"));
    expect(desk.current?.name).toBe("The long way");
    expect(desk.current?.hasUnsavedWork).toBe(false);
  });
});
