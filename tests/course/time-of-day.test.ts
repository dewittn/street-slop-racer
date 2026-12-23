import { beforeEach, describe, expect, test } from "bun:test";
import { CourseStore, type CourseDetails } from "../../src/course/course-store";
import { readTimeOfDay } from "../../src/course/time-of-day";
import type { RaceSetup } from "../../src/course/types";
import { MemoryStorage } from "../memory-storage";

const KEY = "streetview-racer.courses";
const FIELDS_MAIN_READS = [
  "id", "name", "savedAt", "area", "isCircuit", "isOpen", "usesStops", "laps", "start", "finish", "stops", "closures", "raceLength", "setup",
  "bestTimes", "openTimes", "directTimes",
];
const SETUP: RaceSetup = { traffic: "light", speed: "street", rivals: 3, carId: "comet" };

let storage: MemoryStorage;
let store: CourseStore;

beforeEach(() => {
  storage = new MemoryStorage();
  store = new CourseStore(storage);
});

function courseWith(setup: RaceSetup): CourseDetails {
  return {
    name: "Hyde St to Lombard St",
    area: { lat: 37.8022, lon: -122.4175, size: 1200 },
    isCircuit: false,
    isOpen: false,
    usesStops: true,
    laps: 2,
    start: { x: -120, z: 88 },
    finish: { x: 210, z: -40 },
    stops: [],
    closures: [],
    raceLength: 1840,
    setup,
  };
}

function storedFile() {
  return JSON.parse(storage.getItem(KEY) ?? "");
}

describe("reading a time of day", () => {
  test("known times are kept and anything else is afternoon", () => {
    expect(readTimeOfDay("night")).toBe("night");
    expect(readTimeOfDay(undefined)).toBe("afternoon");
    expect(readTimeOfDay("dawn")).toBe("afternoon");
  });
});

describe("saving a time of day", () => {
  test("it comes back with the course", () => {
    store.save(courseWith({ ...SETUP, timeOfDay: "night" }));
    expect(new CourseStore(storage).list()[0].setup).toEqual({ ...SETUP, timeOfDay: "night" });
  });

  test("so does the horn, and the usual one isn't written down", () => {
    store.save(courseWith({ ...SETUP, horn: "train" }));
    expect(new CourseStore(storage).list()[0].setup).toEqual({ ...SETUP, horn: "train" });
    const file = storedFile();
    file.courses[0].setup.horn = "classic";
    storage.setItem(KEY, JSON.stringify(file));
    expect(store.list()[0].setup).toEqual(SETUP);
  });

  test("courses saved without one still load, in the afternoon", () => {
    store.save(courseWith(SETUP));
    expect(storedFile().courses[0].setup).toEqual(SETUP);
    expect(readTimeOfDay(store.list()[0].setup.timeOfDay)).toBe("afternoon");
  });

  test("a time this version doesn't know doesn't damage the list", () => {
    store.save(courseWith(SETUP));
    const file = storedFile();
    file.courses[0].setup.timeOfDay = "dawn";
    storage.setItem(KEY, JSON.stringify(file));
    expect(store.list()[0].setup).toEqual(SETUP);
  });

  test("the main branch finds everything it needs in a night course", () => {
    store.save(courseWith({ ...SETUP, timeOfDay: "night" }));
    const { version, courses } = storedFile();
    expect(version).toBe(1);
    expect(Object.keys(courses[0]).sort()).toEqual([...FIELDS_MAIN_READS].sort());
    expect(courses[0].setup).toMatchObject(SETUP);
  });

  test("day and night share their best times", () => {
    const { id } = store.save(courseWith({ ...SETUP, timeOfDay: "night" }));
    store.recordResult(id, { seconds: 80, traffic: "light", speed: "street", rules: "route" });
    store.save({ ...courseWith(SETUP), id });
    expect(store.bestTime(id, SETUP, "route")).toBe(80);
  });
});
