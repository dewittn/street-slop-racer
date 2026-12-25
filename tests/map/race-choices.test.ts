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

test("the game you picked is still picked next time, and an unknown one is a race", () => {
  expect(new RaceChoices(storage, noCourses).gameId).toBe("race");
  new RaceChoices(storage, noCourses).gameId = "derby";
  expect(new RaceChoices(storage, noCourses).gameId).toBe("derby");
  storage.setItem("streetview-racer.last-game", "chess");
  expect(new RaceChoices(storage, noCourses).gameId).toBe("race");
});

test("with no room left in the browser, your choices still count until you close the page", () => {
  const choices = new RaceChoices(storage, noCourses);
  storage.isFull = true;
  choices.gameId = "free";
  choices.change({ carId: "arrow" });
  expect(choices.gameId).toBe("free");
  expect(choices.setup.carId).toBe("arrow");
});

test("a derby always has traffic, and your own choice comes back in the next game", () => {
  const choices = new RaceChoices(storage, noCourses);
  choices.change({ traffic: "none" });
  choices.gameId = "derby";
  expect(choices.setup).toMatchObject({ traffic: "heavy", rivals: 0 });
  choices.gameId = "race";
  expect(choices.setup).toMatchObject({ traffic: "none", rivals: 3 });
});
