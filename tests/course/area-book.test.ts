import { beforeEach, describe, expect, test } from "bun:test";
import settings from "../../config/areas.json";
import { AreaBook } from "../../src/course/area-book";
import { CourseStore, type CourseDetails } from "../../src/course/course-store";
import { RushScores } from "../../src/course/rush-scores";
import type { Area } from "../../src/geo/projection";
import { MemoryStorage } from "../memory-storage";

const HILL: Area = { lat: 37.8022, lon: -122.4175, size: 1200 };
const NUDGED: Area = { ...HILL, lat: 37.80265 };
const NEXT_DOOR: Area = { ...HILL, lat: 37.805 };
const GINZA: Area = { lat: 35.6712, lon: 139.764, size: 1200 };
const COURSES_KEY = "streetview-racer.courses";
const { storageKey, mostRemembered } = settings;

let storage: MemoryStorage;
let store: CourseStore;
let rushScores: RushScores;
let book: AreaBook;
let minute: number;

function course(name: string, area: Area): CourseDetails {
  const setup = { traffic: "light", speed: "street", rivals: 3, carId: "comet" } as const;
  const layout = { isCircuit: false, isOpen: false, usesStops: true, laps: 1, start: { x: 0, z: 0 }, finish: { x: 90, z: 0 }, stops: [], closures: [] };
  return { name, area, ...layout, raceLength: 900, setup };
}

const listed = () => book.groups().map(({ name, courses }) => [name, ...courses.map((saved) => saved.name)]);

beforeEach(() => {
  storage = new MemoryStorage();
  minute = 0;
  const now = () => new Date(Date.UTC(2026, 0, 1, 12, minute++));
  store = new CourseStore(storage, now);
  rushScores = new RushScores(storage);
  book = new AreaBook(storage, { courses: store, rushScores }, now);
});

describe("courses saved before there were areas", () => {
  test("are grouped by the square they were made in, without writing anything", () => {
    for (const [name, area] of [["Hyde", HILL], ["Chuo", GINZA], ["Lombard", HILL]] as const) store.save(course(name, area));
    const before = storage.getItem(COURSES_KEY);
    expect(listed()).toEqual([[undefined, "Lombard", "Hyde"], [undefined, "Chuo"]]);
    expect(storage.getItem(COURSES_KEY)).toBe(before);
    expect(storage.getItem(storageKey)).toBeNull();
  });

  test("a square that was nudged a little belongs to the same area, and each course keeps its own square", () => {
    store.save(course("Hyde", HILL));
    store.save(course("Lombard", NUDGED));
    const [group, ...others] = book.groups();
    expect(others).toEqual([]);
    expect(group.area).toEqual(HILL);
    expect(group.courses.map(({ area }) => area)).toEqual([NUDGED, HILL]);
  });

  test("a square of another size, or further away, is another area", () => {
    store.save(course("Hyde", HILL));
    store.save(course("Wide", { ...HILL, size: 2000 }));
    store.save(course("North", NEXT_DOOR));
    expect(book.groups()).toHaveLength(3);
  });

  test("every course is listed exactly once, even between two areas", () => {
    const step = (settings.sameAreaShare * 0.8 * HILL.size) / 111_195;
    for (let i = 0; i < 6; i++) store.save(course(`Course ${i}`, { ...HILL, lat: HILL.lat + step * i }));
    const names = book.groups().flatMap(({ courses }) => courses.map(({ name }) => name));
    expect(names.sort()).toEqual(store.list().map(({ name }) => name).sort());
  });

  test("an area with only a Street Rush score is there too", () => {
    rushScores.record(GINZA, { traffic: "light", speed: "street" }, { points: 500, corners: 2 });
    expect(book.groups()).toMatchObject([{ area: GINZA, courses: [] }]);
  });

  test("courses that can't be read are reported and stay where they are", () => {
    storage.setItem(COURSES_KEY, "{broken");
    expect(() => book.groups()).toThrow("Nothing was deleted");
    book.remember(HILL);
    expect(book.find(HILL)?.area).toEqual(HILL);
    expect(storage.getItem(COURSES_KEY)).toBe("{broken");
  });
});

describe("remembering areas", () => {
  test("an area is kept without any courses, the one used last first", () => {
    book.remember(HILL);
    book.remember(GINZA);
    expect(book.groups().map(({ area }) => area)).toEqual([GINZA, HILL]);
    book.remember(HILL);
    expect(book.groups().map(({ area }) => area)).toEqual([HILL, GINZA]);
  });

  test("using a nudged square again keeps the first one, so courses share its streets", () => {
    book.remember(HILL);
    book.remember(NUDGED);
    expect(book.groups().map(({ area }) => area)).toEqual([HILL]);
    expect(book.find(NUDGED)?.area).toEqual(HILL);
  });

  test("a name belongs to the area and its courses, and survives new ones", () => {
    store.save(course("Hyde", HILL));
    book.name(HILL, "  Russian Hill ");
    store.save(course("Lombard", NUDGED));
    book.remember(HILL);
    expect(listed()).toEqual([["Russian Hill", "Lombard", "Hyde"]]);
    expect(book.names).toEqual(["Russian Hill"]);
  });

  test("naming an old area doesn't move it up the list", () => {
    store.save(course("Hyde", HILL));
    store.save(course("Chuo", GINZA));
    book.name(HILL, "Russian Hill");
    expect(listed()).toEqual([[undefined, "Chuo"], ["Russian Hill", "Hyde"]]);
  });

  test("forgetting an area takes only that one off the list, and no scores", () => {
    rushScores.record(GINZA, { traffic: "light", speed: "street" }, { points: 500, corners: 2 });
    book.remember(HILL);
    book.forget(GINZA);
    expect(book.groups().map(({ area }) => area)).toEqual([HILL]);
    expect(rushScores.areas).toEqual([GINZA]);
  });

  test("a long list lets go of the oldest area without courses", () => {
    store.save(course("Hyde", HILL));
    book.name(HILL, "Russian Hill");
    for (let i = 0; i < mostRemembered + 3; i++) book.remember({ ...GINZA, lat: GINZA.lat + i / 10 });
    expect(JSON.parse(storage.getItem(storageKey) as string).areas).toHaveLength(mostRemembered);
    expect(book.find(HILL)?.name).toBe("Russian Hill");
    expect(book.find(GINZA)).toBeUndefined();
  });
});

describe("damaged area names", () => {
  test("don't hide the courses, and are never overwritten", () => {
    store.save(course("Hyde", HILL));
    for (const broken of ["{oops", JSON.stringify({ version: 9, areas: [] }), JSON.stringify({ version: 1, areas: [{ area: HILL }] })]) {
      storage.setItem(storageKey, broken);
      expect(listed()).toEqual([[undefined, "Hyde"]]);
      expect(() => book.name(HILL, "Russian Hill")).toThrow("Nothing was deleted");
      expect(() => book.remember(HILL)).toThrow();
      expect(storage.getItem(storageKey)).toBe(broken);
    }
  });

  test("a full storage is reported", () => {
    storage.isFull = true;
    expect(() => book.remember(HILL)).toThrow("refused to store");
  });
});
