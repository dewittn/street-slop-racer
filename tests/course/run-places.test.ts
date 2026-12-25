import { beforeEach, expect, test } from "bun:test";
import settings from "../../config/areas.json";
import type { CourseLayout } from "../../src/course/course-store";
import { RunPlaces } from "../../src/course/run-places";
import { AREA } from "../flat-world";
import { MemoryStorage } from "../memory-storage";

const { storageKey, mostRemembered } = settings.runPlaces;
const ELSEWHERE = { ...AREA, lat: AREA.lat + 1 };

let storage: MemoryStorage;
let places: RunPlaces;

function placeAt(x: number, area = AREA): CourseLayout {
  return {
    name: "Free drive", area, isCircuit: false, isOpen: true, isFree: true, isStartAutomatic: false, usesStops: true,
    laps: 2, start: { x, z: 0 }, stops: [], closures: [{ x: 1, z: 2 }], raceLength: 50,
  };
}

beforeEach(() => {
  storage = new MemoryStorage();
  places = new RunPlaces(storage);
});

test("each area keeps its latest place", () => {
  places.remember(placeAt(1));
  places.remember(placeAt(2, ELSEWHERE));
  places.remember(placeAt(3));
  expect(new RunPlaces(storage).find(AREA)).toEqual(placeAt(3));
  expect(new RunPlaces(storage).find(ELSEWHERE)).toEqual(placeAt(2, ELSEWHERE));
});

test("a forgotten place is gone, and the others stay", () => {
  places.remember(placeAt(1));
  places.remember(placeAt(2, ELSEWHERE));
  places.forget(AREA);
  expect(places.find(AREA)).toBeUndefined();
  expect(places.find(ELSEWHERE)).toBeDefined();
});

test("the oldest places make room for new ones", () => {
  for (let i = 0; i <= mostRemembered; i++) places.remember(placeAt(i, { ...AREA, lat: i / 10 }));
  expect(places.find({ ...AREA, lat: 0 })).toBeUndefined();
  expect(places.find({ ...AREA, lat: 0.1 })).toBeDefined();
});

test("anything unreadable counts as no place, and the next one can be stored", () => {
  for (const stored of ["{", "null", JSON.stringify({ version: 1, places: [{ area: AREA }] }), JSON.stringify({ version: 2, places: [] })]) {
    storage.setItem(storageKey, stored);
    expect(places.find(AREA)).toBeUndefined();
  }
  places.remember(placeAt(1));
  expect(places.find(AREA)).toBeDefined();
});

test("a full browser is reported", () => {
  storage.isFull = true;
  expect(() => places.remember(placeAt(1))).toThrow("refused to store it");
});
