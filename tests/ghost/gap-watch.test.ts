import { describe, expect, test } from "bun:test";
import type { Route } from "../../src/course/types";
import { GapWatch, splitDistances } from "../../src/ghost/gap-watch";
import { GhostRun, packRun } from "../../src/ghost/ghost-run";
import type { RaceEvent, RaceView } from "../../src/sim/types";

const gate: RaceEvent = { type: "gate", index: 1, total: 3 };
const best = new GhostRun({
  seconds: 60,
  carId: "comet",
  gateTimes: [20, 40, 60],
  track: packRun(Array.from({ length: 601 }, (_, i) => ({ x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, distanceLeft: 1800 - i * 3 }))),
});

function route(isOpen: boolean, gates: number): Route {
  return { isOpen, raceLength: 1800, gates: Array.from({ length: gates }) } as Route;
}

function at(time: number, distanceLeft = 1800): RaceView {
  return { time, player: { distanceLeft } } as RaceView;
}

describe("the gap to the best run", () => {
  test("is measured at each checkpoint in turn, and exactly at the finish", () => {
    const watch = new GapWatch(best, route(false, 4));
    expect(watch.update(at(5), [])).toBeUndefined();
    expect(watch.update(at(19.5), [gate])).toBeCloseTo(-0.5);
    expect(watch.update(at(41.25), [gate])).toBeCloseTo(1.25);
    const finish: RaceEvent = { type: "finish", racerId: 0, place: 1, seconds: 58.9, isPlayer: true };
    expect(watch.update(at(59), [gate, finish])).toBeCloseTo(-1.1);
  });

  test("a rival's finish says nothing about the player", () => {
    const watch = new GapWatch(best, route(false, 4));
    expect(watch.update(at(50), [{ type: "finish", racerId: 2, place: 1, seconds: 50, isPlayer: false }])).toBeUndefined();
  });

  test("open races compare by distance left, once for each distance", () => {
    const watch = new GapWatch(best, route(true, 2));
    expect(watch.update(at(20, 1300), [])).toBeUndefined();
    expect(watch.update(at(22, 1199), [])).toBeCloseTo(2, 1);
    expect(watch.update(at(24, 1250), [])).toBeUndefined();
    expect(watch.update(at(25, 1190), [])).toBeUndefined();
    expect(watch.update(at(39, 598), [])).toBeCloseTo(-1, 1);
  });

  test("open races with checkpoints compare there instead", () => {
    const watch = new GapWatch(best, route(true, 3));
    expect(watch.update(at(22, 500), [])).toBeUndefined();
    expect(watch.update(at(22, 500), [gate])).toBeCloseTo(2);
  });

  test("distances are spread evenly, with fewer on short races", () => {
    expect(splitDistances(900).map(Math.round)).toEqual([600, 300]);
    expect(splitDistances(50000)).toHaveLength(12);
  });
});
