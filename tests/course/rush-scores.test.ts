import { describe, expect, test } from "bun:test";
import tuning from "../../config/rush.json";
import { RushScores } from "../../src/course/rush-scores";
import { MemoryStorage } from "../memory-storage";

const AREA = { lat: 37.8, lon: -122.4, size: 1200 };
const STYLE = { traffic: "light", speed: "fast" } as const;
const { storageKey } = tuning.scores;

describe("Street Rush scores", () => {
  test("keeps the best score of an area, and says when it's new", () => {
    const scores = new RushScores(new MemoryStorage());
    expect(scores.best(AREA, STYLE)).toBeUndefined();
    expect(scores.record(AREA, STYLE, { points: 900, corners: 2 })).toEqual({ best: { points: 900, corners: 2 }, isNew: true });
    expect(scores.record(AREA, STYLE, { points: 700, corners: 3 })).toEqual({ best: { points: 900, corners: 2 }, isNew: false });
    expect(scores.best(AREA, STYLE)).toEqual({ points: 900, corners: 2 });
  });

  test("a run without points isn't a best score", () => {
    const storage = new MemoryStorage();
    expect(new RushScores(storage).record(AREA, STYLE, { points: 0, corners: 0 }).isNew).toBe(false);
    expect(storage.length).toBe(0);
  });

  test("speeds, traffic levels and places are separate, but a nudged square is the same place", () => {
    const scores = new RushScores(new MemoryStorage());
    scores.record(AREA, STYLE, { points: 900, corners: 2 });
    expect(scores.best(AREA, { ...STYLE, speed: "extreme" })).toBeUndefined();
    expect(scores.best(AREA, { ...STYLE, traffic: "none" })).toBeUndefined();
    expect(scores.best({ ...AREA, size: 1300 }, STYLE)).toBeUndefined();
    expect(scores.best({ ...AREA, lat: 37.81 }, STYLE)).toBeUndefined();
    expect(scores.best({ ...AREA, lat: 37.8005 }, STYLE)?.points).toBe(900);
  });

  test("lives under its own key, and leaves saved courses alone", () => {
    const storage = new MemoryStorage();
    storage.setItem("streetview-racer.courses", "courses");
    new RushScores(storage).record(AREA, STYLE, { points: 900, corners: 2 });
    expect(storage.getItem("streetview-racer.courses")).toBe("courses");
    expect(storage.getItem(storageKey)).toContain("900");
  });

  test("a full or damaged storage is reported, and nothing is deleted", () => {
    const storage = new MemoryStorage();
    storage.isFull = true;
    expect(() => new RushScores(storage).record(AREA, STYLE, { points: 900, corners: 2 })).toThrow("refused");
    storage.isFull = false;
    for (const damaged of ["{", '{"version":2,"areas":[]}', '{"version":1,"areas":[{"area":{"lat":1}}]}']) {
      storage.setItem(storageKey, damaged);
      expect(() => new RushScores(storage).best(AREA, STYLE)).toThrow("can't be read");
      expect(storage.getItem(storageKey)).toBe(damaged);
    }
  });
});
