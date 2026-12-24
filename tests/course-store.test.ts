import { beforeEach, describe, expect, test } from "bun:test";
import { CourseStore, CourseStoreError, timesFor, type CourseDetails } from "../src/course/course-store";
import { MemoryStorage } from "./memory-storage";

const KEY = "streetview-racer.courses";

const HYDE_TO_LOMBARD: CourseDetails = {
  name: "Hyde St to Lombard St",
  area: { lat: 37.8022, lon: -122.4175, size: 1200 },
  isCircuit: false,
  isOpen: false,
  usesStops: true,
  laps: 2,
  start: { x: -120.25, z: 88.5 },
  finish: { x: 210, z: -40 },
  stops: [{ x: 10, z: 12 }],
  closures: [{ x: 55, z: -5 }],
  raceLength: 1840,
  setup: { traffic: "light", speed: "street", rivals: 3, carId: "comet" },
};

let storage: MemoryStorage;
let store: CourseStore;
let minute: number;

beforeEach(() => {
  storage = new MemoryStorage();
  minute = 0;
  store = new CourseStore(storage, () => new Date(Date.UTC(2026, 0, 1, 12, minute++)));
});

function storedCourse(changes: Record<string, unknown>): string {
  const saved = store.save(HYDE_TO_LOMBARD);
  return JSON.stringify({ version: 1, courses: [{ ...saved, ...changes }] });
}

describe("saving", () => {
  test("an empty store lists nothing", () => {
    expect(store.list()).toEqual([]);
  });

  test("a saved course comes back unchanged from a new store on the same storage", () => {
    const saved = store.save(HYDE_TO_LOMBARD);
    const [loaded] = new CourseStore(storage).list();
    expect(loaded).toEqual(saved);
    expect(loaded).toMatchObject(HYDE_TO_LOMBARD);
    expect(loaded.bestTimes).toEqual({});
    expect(loaded.openTimes).toEqual({});
    expect(loaded.directTimes).toEqual({});
  });

  test("the stored form keeps every field and the version that earlier copies of the game check", () => {
    const { id } = store.save(HYDE_TO_LOMBARD);
    store.recordResult(id, { seconds: 71.5, traffic: "light", speed: "street", rules: "route" });
    const { version, courses } = JSON.parse(storage.getItem(KEY) as string);
    const added = { id, savedAt: expect.any(String), bestTimes: { light: 71.5 }, openTimes: {}, directTimes: {} };
    expect(version).toBe(1);
    expect(courses).toEqual([{ ...HYDE_TO_LOMBARD, ...added }]);
  });

  test("a circuit is saved without a finish", () => {
    store.save({ ...HYDE_TO_LOMBARD, isCircuit: true, finish: undefined });
    expect(store.list()[0].finish).toBeUndefined();
  });

  test("the course saved last is listed first", () => {
    const first = store.save(HYDE_TO_LOMBARD);
    const second = store.save({ ...HYDE_TO_LOMBARD, name: "Bay St sprint" });
    expect(store.list().map(({ id }) => id)).toEqual([second.id, first.id]);
    store.save({ ...HYDE_TO_LOMBARD, id: first.id });
    expect(store.list().map(({ id }) => id)).toEqual([first.id, second.id]);
  });

  test("saving with an id replaces the course and keeps its best times", () => {
    const { id } = store.save(HYDE_TO_LOMBARD);
    store.recordResult(id, { seconds: 90, traffic: "light", speed: "street", rules: "route" });
    store.save({ ...HYDE_TO_LOMBARD, id, setup: { traffic: "heavy", speed: "fast", rivals: 5, carId: "arrow" } });
    expect(store.list()).toHaveLength(1);
    expect(store.list()[0].setup).toEqual({ traffic: "heavy", speed: "fast", rivals: 5, carId: "arrow" });
    expect(store.bestTime(id, { traffic: "light", speed: "street" }, "route")).toBe(90);
  });

  test("saving with an id nobody knows is an error", () => {
    expect(() => store.save({ ...HYDE_TO_LOMBARD, id: "missing" })).toThrow(CourseStoreError);
  });

  test("a course that would not load back is refused and the others are kept", () => {
    store.save(HYDE_TO_LOMBARD);
    expect(() => store.save({ ...HYDE_TO_LOMBARD, start: { x: Number.NaN, z: 0 } })).toThrow("course.start.x");
    expect(() => store.save({ ...HYDE_TO_LOMBARD, name: "  " })).toThrow("course.name");
    expect(store.list()).toHaveLength(1);
  });

  test("a full storage is reported", () => {
    storage.isFull = true;
    expect(() => store.save(HYDE_TO_LOMBARD)).toThrow("quota exceeded");
  });
});

test("the direction of the start is kept, and one that isn't a number is refused", () => {
  const id = store.save({ ...HYDE_TO_LOMBARD, startFacing: -1.5 }).id;
  expect(new CourseStore(storage).list().find((course) => course.id === id)?.startFacing).toBe(-1.5);
  storage.setItem(KEY, storedCourse({ startFacing: "north" }));
  expect(() => store.list()).toThrow(CourseStoreError);
});

test("a course saved before there were speeds races at street speed", () => {
  storage.setItem(KEY, storedCourse({ setup: { traffic: "heavy", rivals: 1, carId: "comet" }, bestTimes: { heavy: 71 } }));
  const [course] = store.list();
  expect(course.setup.speed).toBe("street");
  expect(store.bestTime(course.id, { traffic: "heavy", speed: "street" }, "route")).toBe(71);
});

describe("renaming and removing", () => {
  test("renaming changes only the name and keeps the order", () => {
    const first = store.save(HYDE_TO_LOMBARD);
    const second = store.save(HYDE_TO_LOMBARD);
    store.rename(first.id, "The crooked one");
    expect(store.list()).toEqual([second, { ...first, name: "The crooked one" }]);
  });

  test("renaming a course that is gone is an error", () => {
    expect(() => store.rename("missing", "Anything")).toThrow(CourseStoreError);
  });

  test("removing takes away only that course", () => {
    const first = store.save(HYDE_TO_LOMBARD);
    const second = store.save(HYDE_TO_LOMBARD);
    store.remove(first.id);
    expect(store.list()).toEqual([second]);
  });
});

describe("best times", () => {
  test("are kept apart for each speed", () => {
    const { id } = store.save(HYDE_TO_LOMBARD);
    store.recordResult(id, { seconds: 90, traffic: "light", speed: "street", rules: "route" });
    store.recordResult(id, { seconds: 55, traffic: "light", speed: "extreme", rules: "route" });
    expect(store.bestTime(id, { traffic: "light", speed: "street" }, "route")).toBe(90);
    expect(store.bestTime(id, { traffic: "light", speed: "extreme" }, "route")).toBe(55);
    expect(store.bestTime(id, { traffic: "light", speed: "fast" }, "route")).toBeUndefined();
  });

  test("only a faster result replaces the best time", () => {
    const { id } = store.save(HYDE_TO_LOMBARD);
    store.recordResult(id, { seconds: 101.4, traffic: "none", speed: "street", rules: "route" });
    store.recordResult(id, { seconds: 120, traffic: "none", speed: "street", rules: "route" });
    expect(store.bestTime(id, { traffic: "none", speed: "street" }, "route")).toBe(101.4);
    store.recordResult(id, { seconds: 98.2, traffic: "none", speed: "street", rules: "route" });
    expect(store.bestTime(id, { traffic: "none", speed: "street" }, "route")).toBe(98.2);
  });

  test("each traffic level has its own best time", () => {
    const { id } = store.save(HYDE_TO_LOMBARD);
    store.recordResult(id, { seconds: 80, traffic: "none", speed: "street", rules: "route" });
    store.recordResult(id, { seconds: 95, traffic: "heavy", speed: "street", rules: "route" });
    expect(store.bestTime(id, { traffic: "none", speed: "street" }, "route")).toBe(80);
    expect(store.bestTime(id, { traffic: "heavy", speed: "street" }, "route")).toBe(95);
    expect(store.bestTime(id, { traffic: "light", speed: "street" }, "route")).toBeUndefined();
  });

  test("a course nobody knows has no best time and accepts no result", () => {
    expect(store.bestTime("missing", { traffic: "none", speed: "street" }, "route")).toBeUndefined();
    expect(() => store.recordResult("missing", { seconds: 80, traffic: "none", speed: "street", rules: "route" })).toThrow(CourseStoreError);
  });

  test("an impossible time is refused", () => {
    const { id } = store.save(HYDE_TO_LOMBARD);
    expect(() => store.recordResult(id, { seconds: 0, traffic: "none", speed: "street", rules: "route" })).toThrow("bestTimes.none");
    expect(() => store.recordResult(id, { seconds: Number.NaN, traffic: "none", speed: "street", rules: "route" })).toThrow("bestTimes.none");
    expect(store.bestTime(id, { traffic: "none", speed: "street" }, "route")).toBeUndefined();
  });
});

describe("open courses", () => {
  test("open and normal times never mix", () => {
    const { id } = store.save(HYDE_TO_LOMBARD);
    store.recordResult(id, { seconds: 90, traffic: "light", speed: "street", rules: "route" });
    store.recordResult(id, { seconds: 70, traffic: "light", speed: "street", rules: "open" });
    store.recordResult(id, { seconds: 75, traffic: "light", speed: "street", rules: "open" });
    expect(store.bestTime(id, { traffic: "light", speed: "street" }, "route")).toBe(90);
    expect(store.bestTime(id, { traffic: "light", speed: "street" }, "open")).toBe(70);
    expect(store.bestTime(id, { traffic: "none", speed: "street" }, "open")).toBeUndefined();
  });

  test("switching a saved course to open keeps one course with both sets of times", () => {
    const { id } = store.save(HYDE_TO_LOMBARD);
    store.recordResult(id, { seconds: 90, traffic: "light", speed: "street", rules: "route" });
    store.save({ ...HYDE_TO_LOMBARD, id, isOpen: true });
    store.recordResult(id, { seconds: 70, traffic: "light", speed: "street", rules: "open" });
    const [course, ...others] = store.list();
    expect(others).toEqual([]);
    expect(course).toMatchObject({ id, isOpen: true, bestTimes: { light: 90 }, openTimes: { light: 70 } });
    expect(timesFor(course, "open")).toEqual({ light: 70 });
    expect(timesFor(course, "route")).toEqual({ light: 90 });
  });

  test("a course saved before open courses existed still loads and can be raced open", () => {
    const old = { ...store.save(HYDE_TO_LOMBARD), bestTimes: { none: 80 }, isOpen: undefined, usesStops: undefined, openTimes: undefined, directTimes: undefined };
    storage.setItem(KEY, JSON.stringify({ version: 1, courses: [old] }));
    expect(storage.getItem(KEY)).not.toContain("pen");
    expect(store.list()).toEqual([{ ...old, isOpen: false, usesStops: true, openTimes: {}, directTimes: {} }]);
    store.recordResult(old.id, { seconds: 60, traffic: "none", speed: "street", rules: "open" });
    expect(store.bestTime(old.id, { traffic: "none", speed: "street" }, "route")).toBe(80);
    expect(store.bestTime(old.id, { traffic: "none", speed: "street" }, "open")).toBe(60);
  });

  test("turning checkpoints off keeps them on the course, with times of its own", () => {
    const { id } = store.save({ ...HYDE_TO_LOMBARD, isOpen: true });
    store.recordResult(id, { seconds: 70, traffic: "light", speed: "street", rules: "open" });
    store.save({ ...HYDE_TO_LOMBARD, id, isOpen: true, usesStops: false });
    store.recordResult(id, { seconds: 50, traffic: "light", speed: "street", rules: "direct" });
    const [course, ...others] = new CourseStore(storage).list();
    expect(others).toEqual([]);
    expect(course).toMatchObject({ id, usesStops: false, stops: HYDE_TO_LOMBARD.stops, bestTimes: {}, openTimes: { light: 70 }, directTimes: { light: 50 } });
  });

  test("a course that is both open and a circuit is refused", () => {
    expect(() => store.save({ ...HYDE_TO_LOMBARD, isCircuit: true, isOpen: true })).toThrow("both open and a circuit");
    expect(store.list()).toEqual([]);
  });
});

describe("damaged data", () => {
  const damaged: [string, () => string, string][] = [
    ["text that isn't JSON", () => "{oops", "JSON"],
    ["a value that isn't an object", () => "[]", "file is not an object"],
    ["another version", () => JSON.stringify({ version: 9, courses: [] }), "version is 9"],
    ["courses that aren't a list", () => JSON.stringify({ version: 1, courses: {} }), "courses is not a list"],
    ["a missing name", () => storedCourse({ name: "" }), "courses[0].name"],
    ["a broken point", () => storedCourse({ stops: [{ x: "1", z: 2 }] }), "courses[0].stops[0].x"],
    ["a broken flag", () => storedCourse({ isCircuit: "yes" }), "courses[0].isCircuit"],
    ["a broken open flag", () => storedCourse({ isOpen: "yes" }), "courses[0].isOpen"],
    ["a broken checkpoints flag", () => storedCourse({ usesStops: 1 }), "courses[0].usesStops"],
    ["a broken time without checkpoints", () => storedCourse({ directTimes: { light: 0 } }), "courses[0].directTimes.light"],
    ["a broken open time", () => storedCourse({ openTimes: { light: -4 } }), "courses[0].openTimes.light"],
    ["an open circuit", () => storedCourse({ isCircuit: true, isOpen: true }), "courses[0] is both open and a circuit"],
    ["an unknown traffic level", () => storedCourse({ setup: { traffic: "jam", rivals: 1, carId: "comet" } }), "setup.traffic"],
    ["an unknown speed", () => storedCourse({ setup: { traffic: "none", speed: "warp", rivals: 1, carId: "comet" } }), "setup.speed"],
    ["negative rivals", () => storedCourse({ setup: { traffic: "none", rivals: -1, carId: "comet" } }), "setup.rivals"],
    ["a size of zero", () => storedCourse({ area: { lat: 1, lon: 1, size: 0 } }), "area.size"],
  ];

  test.each(damaged)("%s is reported and left alone", (_, makeText, detail) => {
    const broken = makeText();
    storage.setItem(KEY, broken);
    expect(() => store.list()).toThrow(CourseStoreError);
    expect(() => store.list()).toThrow(detail);
    expect(() => store.save(HYDE_TO_LOMBARD)).toThrow(CourseStoreError);
    expect(() => store.remove("anything")).toThrow(CourseStoreError);
    expect(storage.getItem(KEY)).toBe(broken);
  });
});
