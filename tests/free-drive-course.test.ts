import { beforeEach, describe, expect, test } from "bun:test";
import { CourseStore } from "../src/course/course-store";
import { snapToRoad } from "../src/course/planner";
import type { Anchor } from "../src/course/types";
import { SettingsStore } from "../src/settings/settings-store";
import { CourseSession } from "../src/ui/map/course-session";
import { buildRoadNetwork } from "../src/world/road-network";
import { AREA, crossroads } from "./flat-world";
import { MemoryStorage } from "./memory-storage";

const KEY = "streetview-racer.courses";
const network = buildRoadNetwork(crossroads(), AREA);
const SETUP = { traffic: "light", speed: "street", rivals: 3, carId: "comet" } as const;
const at = (x: number, z: number) => snapToRoad(network, { x, z }) as Anchor;

let storage: MemoryStorage;
let store: CourseStore;
let session: CourseSession;

function openSession(course = undefined as ReturnType<CourseStore["save"]> | undefined): CourseSession {
  const settings = new SettingsStore(new MemoryStorage(), "de-DE");
  return new CourseSession({ area: AREA, network, settings, course, onChange: () => undefined });
}

beforeEach(() => {
  storage = new MemoryStorage();
  store = new CourseStore(storage);
  session = openSession();
});

describe("a course saved as a free drive", () => {
  test("is ready to drive without any marker", () => {
    session.editor.setShape("free");
    expect(session.problem).toBeUndefined();
    expect(session.editor.plan.route?.isFree).toBe(true);
    expect(session.sign).toEqual({ title: "Free drive", detail: "Starts on North St, then go anywhere." });
  });

  test("offers only the start marker and closing streets", () => {
    session.editor.setShape("free");
    expect(session.editor.tool).toBe("start");
    session.editor.pickTool("finish");
    session.editor.pickTool("checkpoint");
    expect(session.editor.tool).toBe("start");
    session.editor.pickTool("erase");
    expect(session.editor.tool).toBe("erase");
  });

  test("can't be raced until it gets a course type", () => {
    session.editor.setShape("free");
    expect(session.raceProblem).toContain("free drive");
    session.editor.setShape("open");
    expect(session.raceProblem).toBe("Pick a street for the start line.");
  });

  test("a start marker moves where it begins, and can be placed again", () => {
    session.editor.setShape("free");
    session.editor.place(at(-250, 0), 10);
    expect(session.editor.tool).toBe("start");
    expect(session.name).toBe("West St free drive");
  });

  test("hides the finish and checkpoints, and another type brings them back", () => {
    for (const [tool, x, z] of [["start", -250, 0], ["finish", 0, 280], ["checkpoint", -100, 0]] as const) {
      session.editor.pickTool(tool);
      session.editor.place(at(x, z), 10);
    }
    session.editor.setShape("free");
    expect(session.editor.markers.map(({ ref }) => ref.kind)).toEqual(["start"]);
    session.editor.setShape("open");
    expect(session.editor.markers.map(({ ref }) => ref.kind)).toEqual(["start", "checkpoint", "finish"]);
  });
});

describe("keeping free drives saved before it was a game", () => {
  test("comes back as a free drive, still without a marker", () => {
    session.editor.setShape("free");
    session.save(store, SETUP);
    const [course] = store.list();
    const again = openSession(course);
    expect(again.editor.shape).toBe("free");
    expect(again.editor.markers).toEqual([]);
    expect(again.lostPoints).toBe(0);
    expect(again.isSaved).toBe(true);
  });

  test("keeps a start marker, as a second free drive in the same area", () => {
    session.editor.setShape("free");
    const again = openSession(session.save(store, SETUP));
    again.editor.place(at(-250, 0), 10);
    expect(again.isSaved).toBe(false);
    again.save(store, SETUP);
    expect(store.list().map(({ name }) => name)).toEqual(["West St free drive", "Free drive"]);
    expect(openSession(store.list()[0]).editor.markers).toHaveLength(1);
  });

  test("driving the same one again doesn't add another", () => {
    session.editor.setShape("free");
    session.save(store, SETUP);
    const next = openSession();
    next.editor.setShape("free");
    next.save(store, SETUP);
    expect(store.list()).toHaveLength(1);
  });

  test("an earlier copy of the game that drops the new fields doesn't turn it into another type", () => {
    session.editor.setShape("free");
    session.save(store, SETUP);
    const { version, courses } = JSON.parse(storage.getItem(KEY) as string);
    const { isFree, isStartAutomatic, ...known } = courses[0];
    expect([isFree, isStartAutomatic]).toEqual([true, true]);
    expect(known).toMatchObject({ isOpen: true, isCircuit: false, start: { x: expect.any(Number), z: expect.any(Number) } });
    storage.setItem(KEY, JSON.stringify({ version, courses: [known] }));
    expect(openSession(store.list()[0]).editor.shape).toBe("free");
  });
});
