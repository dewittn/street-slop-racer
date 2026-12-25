import { beforeEach, describe, expect, test } from "bun:test";
import { CourseStore, type SavedCourse } from "../src/course/course-store";
import { snapToRoad } from "../src/course/planner";
import { RunPlaces } from "../src/course/run-places";
import type { Anchor, RaceSetup } from "../src/course/types";
import { SettingsStore } from "../src/settings/settings-store";
import { CourseDesk } from "../src/ui/map/course-desk";
import type { Tool } from "../src/ui/map/course-editor";
import type { CourseSession } from "../src/ui/map/course-session";
import { courseRows, type CourseRow, type CoursesHandlers } from "../src/ui/map/courses-page";
import { buildRoadNetwork } from "../src/world/road-network";
import { AREA, crossroads } from "./flat-world";
import { MemoryStorage } from "./memory-storage";

const network = buildRoadNetwork(crossroads(), AREA);
const square = { area: AREA, network };
const NUDGED = { ...AREA, lat: AREA.lat + 0.0005 };
const SETUP: RaceSetup = { traffic: "light", speed: "street", rivals: 3, carId: "comet" };
const nothing: CoursesHandlers = {
  onPickCourse: () => undefined,
  onPickUnsaved: () => undefined,
  onNewCourse: () => undefined,
  onRenameCourse: () => undefined,
  onRenameUnsaved: () => undefined,
  onDeleteCourse: () => undefined,
};

let store: CourseStore;
let desk: CourseDesk;
let places: RunPlaces;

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
  return drawCourse(desk.start(square), finishZ).save(store, SETUP);
}

function listed(style = SETUP): CourseRow[] {
  if (!desk.current) return [];
  const view = { current: desk.current, saved: store.list(), unsaved: desk.unsavedIn(AREA), units: "km" as const, style };
  return courseRows(view, nothing);
}

function rows(): string[] {
  return listed().map(({ name, note, isCurrent }) => `${isCurrent ? "* " : ""}${name}${note ? `, ${note}` : ""}`);
}

beforeEach(() => {
  store = new CourseStore(new MemoryStorage());
  places = new RunPlaces(new MemoryStorage());
  desk = openDesk();
});

function openDesk(): CourseDesk {
  return new CourseDesk(new SettingsStore(new MemoryStorage(), "de-DE"), places, () => undefined);
}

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
    expect(rows()).toEqual(["* New course", "West St to North St"]);
  });

  test("changes to a saved course are still there after opening another", () => {
    const [first, second] = [savedCourse(280), savedCourse(-280)];
    const session = desk.open(first, network);
    session.typedName = "Better";
    desk.open(second, network);
    expect(desk.open(first, network)).toBe(session);
    expect(rows()).toContain("* West St to North St, Not saved");
  });

  test("a saved course with a new layout becomes a course of its own", () => {
    const course = savedCourse(280);
    place(desk.open(course, network), "finish", 0, -200);
    expect(rows()).toEqual(["* West St to North St, Not saved", "West St to North St"]);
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
});

describe("the list of courses", () => {
  test("tells each course's type and length, and its best time in the style you're racing", () => {
    const course = savedCourse(280);
    desk.open(course, network);
    expect(listed()).toMatchObject([{ detail: "Point to point, 490 m", note: "" }]);
    store.recordResult(course.id, { seconds: 62.4, traffic: "light", speed: "street", rules: "route" });
    expect(listed()).toMatchObject([{ note: "1:02.4" }]);
    expect(listed({ ...SETUP, traffic: "heavy" })).toMatchObject([{ note: "" }]);
  });

  test("a half-made course has no length yet, and only saved ones can be deleted", () => {
    savedCourse(280);
    place(desk.start(square), "start", -250, 0);
    expect(listed().map(({ detail, remove }) => [detail, remove !== undefined])).toEqual([
      ["", false],
      ["Point to point, 490 m", true],
    ]);
  });

  test("circuits with a different number of laps can be told apart", () => {
    for (const laps of [2, 3]) {
      const session = desk.start(square);
      session.editor.setShape("circuit");
      place(session, "start", -250, 0);
      place(session, "checkpoint", 0, 280);
      session.editor.setLaps(laps);
      session.save(store, SETUP);
    }
    expect(listed().map(({ detail }) => detail)).toEqual([expect.stringContaining("Circuit, 3 laps"), expect.stringContaining("Circuit, 2 laps")]);
  });
});

describe("saving a course you're still working on", () => {
  const saveWithFinishAt = (session: CourseSession, z: number) => {
    place(session, "finish", 0, z);
    return session.save(store, SETUP);
  };

  test("a course you just made is updated, not saved again beside itself", () => {
    const session = drawCourse(desk.start(square));
    const first = session.save(store, SETUP);
    place(session, "start", 0, -250);
    const second = session.save(store, SETUP);
    expect(second.id).toBe(first.id);
    expect(second.name).toBe("North St sprint");
    expect(store.list()).toHaveLength(1);
    expect(session.hasUnsavedWork).toBe(false);
  });

  test("moving a marker along the same streets doesn't number the name", () => {
    const session = drawCourse(desk.start(square));
    session.save(store, SETUP);
    expect(saveWithFinishAt(session, 200).name).toBe("West St to North St");
  });

  test("once it has a best time, a new layout becomes a course of its own", () => {
    const session = drawCourse(desk.start(square));
    const { id } = session.save(store, SETUP);
    store.recordResult(id, { seconds: 60, traffic: "light", speed: "street", rules: "open" });
    saveWithFinishAt(session, -200);
    expect(store.list()).toHaveLength(2);
    expect(store.bestTime(id, SETUP, "open")).toBe(60);
  });

  test("a course you renamed, or opened again from the list, is left as it is", () => {
    const renamed = drawCourse(desk.start(square));
    desk.noteRenamed(store.rename(renamed.save(store, SETUP).id, "Keep me"));
    saveWithFinishAt(renamed, 200);
    expect(store.list().map(({ name }) => name)).toEqual(["West St to North St", "Keep me"]);

    const reopened = drawCourse(desk.start(square), -280);
    const kept = reopened.save(store, SETUP);
    place(reopened, "finish", 0, -200);
    desk.open(kept, network);
    reopened.save(store, SETUP);
    expect(store.list()).toHaveLength(4);
  });
});

describe("the start and closed streets of the other games", () => {
  const keep = (session: CourseSession) => session.runPlace && places.remember(session.runPlace);

  test("come back after a reload, and stay while the course changes", () => {
    const session = drawCourse(desk.start(square));
    place(session, "start", -250, 0);
    session.runEditor.place(snapToRoad(network, { x: 200, z: 0 }) as Anchor, 10);
    session.runEditor.turnStart();
    const { heading } = session.runEditor.start ?? {};
    session.runEditor.toggleClosure(2);
    keep(session);
    const again = openDesk().start(square);
    drawCourse(again);
    expect(again.runEditor.start).toMatchObject({ x: expect.closeTo(200), heading });
    expect([...again.runEditor.draft.closedEdges]).toEqual([2]);
    expect(again.editor.draft.closedEdges.size).toBe(0);
    expect(again.runPlace).toBeDefined();
  });

  test("streets closed without a start keep the start open", () => {
    const session = desk.start(square);
    session.runEditor.toggleClosure(1);
    keep(session);
    const { draft } = openDesk().start(square).runEditor;
    expect(draft.start).toBeUndefined();
    expect([...draft.closedEdges]).toEqual([1]);
  });

  test("aren't kept while they only follow the course", () => {
    const session = drawCourse(desk.start(square));
    expect(session.runEditor.draft.start).toBeDefined();
    expect(session.runPlace).toBeUndefined();
  });

  test("belong to the course you had open, not to every course in the area", () => {
    desk.start(square).runEditor.toggleClosure(1);
    keep(desk.current as CourseSession);
    desk = openDesk();
    expect(desk.start(square).runEditor.draft.closedEdges.size).toBe(1);
    expect(desk.start(square).runEditor.draft.closedEdges.size).toBe(0);
    expect(desk.start({ area: NUDGED, network }).runEditor.draft.closedEdges.size).toBe(0);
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
    expect(session.save(store, { ...SETUP, traffic: "heavy" })).toMatchObject({ id: second.id, name: "West St to North St 2" });
  });

  test("a name someone typed is used as it is", () => {
    savedCourse(280);
    const session = drawCourse(desk.start(square), 200);
    session.typedName = "West St to North St";
    expect(session.save(store, SETUP).name).toBe("West St to North St");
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
