import { beforeEach, describe, expect, test } from "bun:test";
import settings from "../../config/ghost.json";
import { CourseStore, type CourseDetails } from "../../src/course/course-store";
import { packRun, type Ghost } from "../../src/ghost/ghost-run";
import { GhostStore, type GhostConditions } from "../../src/ghost/ghost-store";
import { MemoryStorage } from "../memory-storage";

const KEY = "streetview-racer.ghosts";
const COURSES_KEY = "streetview-racer.courses";
const LIGHT: GhostConditions = { courseId: "a", rules: "route", traffic: "light", speed: "street" };
const COURSE: CourseDetails = {
  name: "Hyde St",
  area: { lat: 37.8022, lon: -122.4175, size: 1200 },
  isCircuit: false,
  isOpen: true,
  usesStops: true,
  laps: 1,
  start: { x: 0, z: 0 },
  finish: { x: 200, z: 0 },
  stops: [],
  closures: [],
  raceLength: 200,
  setup: { traffic: "light", speed: "fast", rivals: 3, carId: "comet" },
};
const place = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, distanceLeft: 9 };

class SmallStorage extends MemoryStorage {
  room = Infinity;

  override setItem(key: string, value: string): void {
    const others = [KEY, COURSES_KEY].filter((other) => other !== key).reduce((total, other) => total + (this.getItem(other)?.length ?? 0), 0);
    if (others + value.length > this.room) throw new Error("quota exceeded");
    super.setItem(key, value);
  }
}

let storage: SmallStorage;
let day: number;
let ghosts: GhostStore;

beforeEach(() => {
  storage = new SmallStorage();
  day = 1;
  ghosts = new GhostStore(storage, () => new Date(Date.UTC(2026, 0, day++)));
});

function ghost(seconds: number, length = 2): Ghost {
  return { seconds, carId: "comet", gateTimes: [], track: packRun(Array.from({ length }, (_, i) => ({ ...place, x: i }))) };
}

describe("the ghost store", () => {
  test("keeps one ghost for each set of conditions", () => {
    ghosts.keepIfFastest(LIGHT, ghost(60));
    ghosts.keepIfFastest({ ...LIGHT, speed: "fast" }, ghost(40));
    ghosts.keepIfFastest({ ...LIGHT, rules: "open" }, ghost(50));
    expect(ghosts.find(LIGHT)?.seconds).toBe(60);
    expect(ghosts.find({ ...LIGHT, speed: "fast" })?.seconds).toBe(40);
    expect(ghosts.find({ ...LIGHT, rules: "open" })?.seconds).toBe(50);
    expect(ghosts.find({ ...LIGHT, traffic: "none" })).toBeUndefined();
  });

  test("only a faster run replaces the ghost", () => {
    expect(ghosts.keepIfFastest(LIGHT, ghost(60))).toBe(true);
    expect(ghosts.keepIfFastest(LIGHT, ghost(61))).toBe(false);
    expect(ghosts.keepIfFastest(LIGHT, ghost(58))).toBe(true);
    expect(ghosts.find(LIGHT)?.seconds).toBe(58);
  });

  test("drops the oldest ghosts when they take too much room together", () => {
    const big = { ...ghost(60), track: "A".repeat(settings.totalCharacters * 0.4) };
    for (const courseId of ["a", "b", "c"]) ghosts.keepIfFastest({ ...LIGHT, courseId }, big);
    const kept = JSON.parse(storage.getItem(KEY) ?? "") as { ghosts: { courseId: string }[] };
    expect(kept.ghosts.map(({ courseId }) => courseId)).toEqual(["c", "b"]);
  });

  test.each(["{oops", "[]", "null", JSON.stringify({ version: 9, ghosts: [] }), JSON.stringify({ version: 1, ghosts: [{ courseId: "a" }, null] })])(
    "ignores stored text it can't use: %s",
    (stored) => {
      storage.setItem(KEY, stored);
      expect(ghosts.find(LIGHT)).toBeUndefined();
      expect(ghosts.keepIfFastest(LIGHT, ghost(60))).toBe(true);
      expect(ghosts.find(LIGHT)?.seconds).toBe(60);
    },
  );

  test("a ghost whose run is damaged counts as no ghost", () => {
    ghosts.keepIfFastest(LIGHT, { ...ghost(60), track: "!!" });
    expect(ghosts.find(LIGHT)).toBeUndefined();
    expect(ghosts.keepIfFastest(LIGHT, ghost(70))).toBe(true);
  });
});

describe("ghosts beside the saved courses", () => {
  function openCourses(): CourseStore {
    return new CourseStore(storage, undefined, ghosts);
  }

  test("removing a course removes its ghosts and no others", () => {
    const courses = openCourses();
    const [first, second] = [courses.save(COURSE), courses.save(COURSE)];
    for (const { id } of [first, second]) ghosts.keepIfFastest({ ...LIGHT, courseId: id }, ghost(60));
    courses.remove(first.id);
    expect(ghosts.find({ ...LIGHT, courseId: first.id })).toBeUndefined();
    expect(ghosts.find({ ...LIGHT, courseId: second.id })?.seconds).toBe(60);
  });

  test("a full storage gives up ghosts, oldest first, so a best time is still saved", () => {
    const courses = openCourses();
    const { id } = courses.save(COURSE);
    for (const courseId of ["old", "new"]) ghosts.keepIfFastest({ ...LIGHT, courseId }, ghost(60, 400));
    storage.room = (storage.getItem(KEY)?.length ?? 0) + (storage.getItem(COURSES_KEY)?.length ?? 0) + 4;
    courses.recordResult(id, { seconds: 71.25, traffic: "light", speed: "fast", rules: "open" });
    expect(courses.bestTime(id, { traffic: "light", speed: "fast" }, "open")).toBe(71.25);
    expect(ghosts.find({ ...LIGHT, courseId: "old" })).toBeUndefined();
    expect(ghosts.find({ ...LIGHT, courseId: "new" })?.seconds).toBe(60);
  });

  test("a storage that takes nothing at all is still reported", () => {
    const courses = openCourses();
    ghosts.keepIfFastest(LIGHT, ghost(60));
    storage.room = 10;
    expect(() => courses.save(COURSE)).toThrow("quota exceeded");
    expect(ghosts.keepIfFastest(LIGHT, ghost(50))).toBe(false);
  });

  test("courses saved here hold only what main reads, in the format it reads", () => {
    const courses = openCourses();
    const { id } = courses.save(COURSE);
    ghosts.keepIfFastest({ ...LIGHT, courseId: id }, ghost(60));
    courses.recordResult(id, { seconds: 71.25, traffic: "light", speed: "fast", rules: "open" });
    const stored = JSON.parse(storage.getItem(COURSES_KEY) ?? "") as { version: number; courses: object[] };
    expect(stored.version).toBe(1);
    expect(stored.courses).toEqual([
      { ...COURSE, id, savedAt: expect.any(String), bestTimes: {}, openTimes: { "fast-light": 71.25 }, directTimes: {} },
    ]);
    expect(new CourseStore(storage).list()).toEqual(stored.courses as never);
  });
});
