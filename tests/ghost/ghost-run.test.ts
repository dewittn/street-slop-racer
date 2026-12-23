import { beforeAll, describe, expect, test } from "bun:test";
import { GhostRecorder } from "../../src/ghost/ghost-recorder";
import { GhostRun, packRun, type Ghost, type GhostSample } from "../../src/ghost/ghost-run";
import type { RaceView } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import { FRAME, hillCourse, type HillCourse } from "../hill-race";
import { loadRussianHill } from "../russian-hill";

type Trail = { time: number; x: number; y: number; z: number; distanceLeft: number }[];

let course: HillCourse;
let ghost: Ghost;
let trail: Trail;

beforeAll(async () => {
  course = hillCourse(await loadRussianHill(), false);
  ({ ghost, trail } = record());
});

function record(): { ghost: Ghost; trail: Trail } {
  const race = course.makeRace({ speed: "extreme" });
  const recorder = new GhostRecorder();
  const driven: Trail = [];
  while (race.phase !== "finished") {
    const events = race.update(FRAME, race.demoInput(FRAME));
    recorder.watch(race, events);
    const { x, y, z } = race.player.vehicle;
    driven.push({ time: race.time, x, y, z, distanceLeft: race.player.distanceLeft });
  }
  return { ghost: recorder.finish(race.player) as Ghost, trail: driven };
}

function samples(...places: Partial<GhostSample>[]): GhostSample[] {
  return places.map((place) => ({ x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, distanceLeft: 0, ...place }));
}

function runOf(...places: Partial<GhostSample>[]): GhostRun {
  return new GhostRun({ seconds: (places.length - 1) / 10, carId: "comet", gateTimes: [], track: packRun(samples(...places)) });
}

describe("a recorded run", () => {
  test("follows the drive closely from start to finish", () => {
    const run = new GhostRun(ghost);
    const misses = trail.filter(({ time }) => time > 0).map(({ time, x, y, z }) => {
      const pose = run.poseAt(time);
      return Math.hypot(pose.x - x, pose.y - y, pose.z - z);
    });
    misses.sort((a, b) => a - b);
    expect(misses[Math.floor(misses.length * 0.95)]).toBeLessThan(0.15);
    expect(run.gateTimes).toHaveLength(course.route.gates.length - 1);
  });

  test("is small enough to keep dozens of them", () => {
    expect(ghost.track.length / ghost.seconds).toBeLessThan(130);
  });

  test("knows when it was a given distance from the finish", () => {
    const run = new GhostRun(ghost);
    for (const { time, distanceLeft } of trail.filter((_, i) => i % 200 === 199)) {
      expect(Math.abs(run.timeAtDistanceLeft(distanceLeft) - time)).toBeLessThan(0.1);
    }
    expect(run.timeAtDistanceLeft(1e6)).toBe(0);
    expect(run.timeAtDistanceLeft(-50)).toBe(run.seconds);
  });

  test("never slides across town when the car was put back on the course", () => {
    const run = runOf({ x: 0 }, { x: 1 }, { x: 300 }, { x: 301 });
    expect(run.poseAt(0.15).x).toBeCloseTo(1, 1);
    expect(run.poseAt(0.2).x).toBeCloseTo(300, 1);
  });

  test("uses the first time it came this close, even after driving away again", () => {
    const run = runOf({ distanceLeft: 100 }, { distanceLeft: 80 }, { distanceLeft: 95 }, { distanceLeft: 60 });
    expect(run.timeAtDistanceLeft(80)).toBeCloseTo(0.1);
    expect(run.timeAtDistanceLeft(70)).toBeCloseTo(0.25);
  });

  test("without movement is refused", () => {
    expect(() => runOf({ x: 1 })).toThrow("no movement");
  });
});

describe("the recorder", () => {
  test("has nothing to keep before the finish", () => {
    const race = course.makeRace();
    const recorder = new GhostRecorder();
    for (let i = 0; i < 600; i++) recorder.watch(race, race.update(FRAME, NO_INPUT));
    expect(recorder.finish(race.player)).toBeUndefined();
  });

  test("gives up on a run that is far too long", () => {
    const recorder = new GhostRecorder();
    const { player } = course.makeRace();
    for (let time = 0; time < 1000; time += 0.5) recorder.watch({ phase: "racing", time, player } as unknown as RaceView, []);
    expect(recorder.finish({ ...player, vehicle: player.vehicle, carId: "comet", finishTime: 1000 } as never)).toBeUndefined();
  });
});
