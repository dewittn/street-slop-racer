import { beforeEach, expect, test } from "bun:test";
import type { SavedCourse } from "../../src/course/course-store";
import type { RaceSetup } from "../../src/course/types";
import { RaceChoices } from "../../src/ui/map/race-choices";
import { MemoryStorage } from "../memory-storage";

const KEY = "streetview-racer.last-setup";
const USUAL: RaceSetup = { traffic: "light", speed: "street", rivals: 3, carId: "comet" };
const noCourses = { list: () => [] };

let storage: MemoryStorage;

beforeEach(() => {
  storage = new MemoryStorage();
});

test("your car and settings are still there next time", () => {
  new RaceChoices(storage, noCourses).change({ carId: "arrow", timeOfDay: "night", horn: "train" });
  expect(new RaceChoices(storage, noCourses).setup).toEqual({ ...USUAL, carId: "arrow", timeOfDay: "night", horn: "train" });
});

test("the first time, they come from the course you raced last", () => {
  const setup: RaceSetup = { ...USUAL, carId: "hauler", traffic: "heavy" };
  const courses = { list: () => [{ setup } as SavedCourse] };
  expect(new RaceChoices(storage, courses).setup).toEqual(setup);
});

test("anything unreadable falls back to the usual car and settings", () => {
  const damaged = { list: () => { throw new Error("damaged"); } };
  expect(new RaceChoices(storage, damaged).setup).toEqual(USUAL);
  for (const stored of ["{", "null", JSON.stringify({ ...USUAL, speed: "warp" }), JSON.stringify({ ...USUAL, carId: "sold" })]) {
    storage.setItem(KEY, stored);
    expect(new RaceChoices(storage, noCourses).setup).toEqual(USUAL);
  }
});

test("a derby always has traffic, and your own choice comes back in the next game", () => {
  const choices = new RaceChoices(storage, noCourses);
  choices.change({ traffic: "none" });
  choices.gameId = "derby";
  expect(choices.setup).toMatchObject({ traffic: "heavy", rivals: 0 });
  choices.gameId = "race";
  expect(choices.setup).toMatchObject({ traffic: "none", rivals: 3 });
});

test("going on without a course picks a game that needs none, unless you already have one", () => {
  const choices = new RaceChoices(storage, noCourses);
  choices.playWithoutCourse();
  expect(choices.gameId).toBe("rush");
  choices.gameId = "derby";
  choices.playWithoutCourse();
  expect(choices.gameId).toBe("derby");
});
