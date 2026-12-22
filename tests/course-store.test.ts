import { beforeEach, describe, expect, test } from "bun:test";
import { CourseStore, CourseStoreError, timesFor, type CourseDetails } from "../src/course/course-store";

const KEY = "streetview-racer.courses";

class MemoryStorage implements Storage {
  readonly #items = new Map<string, string>();
  isFull = false;

  get length(): number {
    return this.#items.size;
  }

  key(index: number): string | null {
    return [...this.#items.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    return this.#items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.isFull) throw new Error("quota exceeded");
    this.#items.set(key, value);
  }

  removeItem(key: string): void {
    this.#items.delete(key);
  }

  clear(): void {
    this.#items.clear();
  }
}

const HYDE_TO_LOMBARD: CourseDetails = {
  name: "Hyde St to Lombard St",
  area: { lat: 37.8022, lon: -122.4175, size: 1200 },
  isCircuit: false,
  isOpen: false,
  laps: 2,
  start: { x: -120.25, z: 88.5 },
  finish: { x: 210, z: -40 },
  stops: [{ x: 10, z: 12 }],
  closures: [{ x: 55, z: -5 }],
  raceLength: 1840,
  setup: { traffic: "light", rivals: 3, carId: "comet" },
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
    store.recordResult(id, { seconds: 90, traffic: "light", isOpen: false });
    store.save({ ...HYDE_TO_LOMBARD, id, setup: { traffic: "heavy", rivals: 5, carId: "arrow" } });
    expect(store.list()).toHaveLength(1);
    expect(store.list()[0].setup).toEqual({ traffic: "heavy", rivals: 5, carId: "arrow" });
    expect(store.bestTime(id, "light", false)).toBe(90);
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
  test("only a faster result replaces the best time", () => {
    const { id } = store.save(HYDE_TO_LOMBARD);
    store.recordResult(id, { seconds: 101.4, traffic: "none", isOpen: false });
    store.recordResult(id, { seconds: 120, traffic: "none", isOpen: false });
    expect(store.bestTime(id, "none", false)).toBe(101.4);
    store.recordResult(id, { seconds: 98.2, traffic: "none", isOpen: false });
    expect(store.bestTime(id, "none", false)).toBe(98.2);
  });

  test("each traffic level has its own best time", () => {
    const { id } = store.save(HYDE_TO_LOMBARD);
    store.recordResult(id, { seconds: 80, traffic: "none", isOpen: false });
    store.recordResult(id, { seconds: 95, traffic: "heavy", isOpen: false });
    expect(store.bestTime(id, "none", false)).toBe(80);
    expect(store.bestTime(id, "heavy", false)).toBe(95);
    expect(store.bestTime(id, "light", false)).toBeUndefined();
  });

  test("a course nobody knows has no best time and accepts no result", () => {
    expect(store.bestTime("missing", "none", false)).toBeUndefined();
    expect(() => store.recordResult("missing", { seconds: 80, traffic: "none", isOpen: false })).toThrow(CourseStoreError);
  });

  test("an impossible time is refused", () => {
    const { id } = store.save(HYDE_TO_LOMBARD);
    expect(() => store.recordResult(id, { seconds: 0, traffic: "none", isOpen: false })).toThrow("bestTimes.none");
    expect(() => store.recordResult(id, { seconds: Number.NaN, traffic: "none", isOpen: false })).toThrow("bestTimes.none");
    expect(store.bestTime(id, "none", false)).toBeUndefined();
  });
});

describe("open courses", () => {
  test("open and normal times never mix", () => {
    const { id } = store.save(HYDE_TO_LOMBARD);
    store.recordResult(id, { seconds: 90, traffic: "light", isOpen: false });
    store.recordResult(id, { seconds: 70, traffic: "light", isOpen: true });
    store.recordResult(id, { seconds: 75, traffic: "light", isOpen: true });
    expect(store.bestTime(id, "light", false)).toBe(90);
    expect(store.bestTime(id, "light", true)).toBe(70);
    expect(store.bestTime(id, "none", true)).toBeUndefined();
  });

  test("switching a saved course to open keeps one course with both sets of times", () => {
    const { id } = store.save(HYDE_TO_LOMBARD);
    store.recordResult(id, { seconds: 90, traffic: "light", isOpen: false });
    store.save({ ...HYDE_TO_LOMBARD, id, isOpen: true });
    store.recordResult(id, { seconds: 70, traffic: "light", isOpen: true });
    const [course, ...others] = store.list();
    expect(others).toEqual([]);
    expect(course).toMatchObject({ id, isOpen: true, bestTimes: { light: 90 }, openTimes: { light: 70 } });
    expect(timesFor(course, true)).toEqual({ light: 70 });
    expect(timesFor(course, false)).toEqual({ light: 90 });
  });

  test("a course saved before open courses existed still loads and can be raced open", () => {
    const old = { ...store.save(HYDE_TO_LOMBARD), bestTimes: { none: 80 }, isOpen: undefined, openTimes: undefined };
    storage.setItem(KEY, JSON.stringify({ version: 1, courses: [old] }));
    expect(storage.getItem(KEY)).not.toContain("pen");
    expect(store.list()).toEqual([{ ...old, isOpen: false, openTimes: {} }]);
    store.recordResult(old.id, { seconds: 60, traffic: "none", isOpen: true });
    expect(store.bestTime(old.id, "none", false)).toBe(80);
    expect(store.bestTime(old.id, "none", true)).toBe(60);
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
    ["a broken open time", () => storedCourse({ openTimes: { light: -4 } }), "courses[0].openTimes.light"],
    ["an open circuit", () => storedCourse({ isCircuit: true, isOpen: true }), "courses[0] is both open and a circuit"],
    ["an unknown traffic level", () => storedCourse({ setup: { traffic: "jam", rivals: 1, carId: "comet" } }), "setup.traffic"],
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
