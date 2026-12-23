import { beforeAll, describe, expect, test } from "bun:test";
import tuning from "../../config/rush.json";
import { planRush, type RushCourse } from "../../src/course/rush-chain";
import type { RushPlan } from "../../src/course/types";
import { Race } from "../../src/sim/race";
import { RushRun } from "../../src/sim/rush-run";
import type { RaceEvent, RaceView } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import type { City } from "../../src/world/city";
import { loadRussianHill } from "../russian-hill";

const FRAME = 1 / 60;
const PLAN: RushPlan = { seed: 1, legs: [600, 804, 1000].map((metres) => ({ metres, turns: 1, seconds: metres / 40 })) };
const { startSeconds, lowSeconds } = tuning.clock;

function at(time: number, speed = 0): Pick<RaceView, "time" | "player"> {
  return { time, player: { vehicle: { vx: speed, vz: 0 } } } as Pick<RaceView, "time" | "player">;
}

function gate(index: number): RaceEvent {
  return { type: "gate", index, total: PLAN.legs.length };
}

describe("the clock and the score", () => {
  test("a corner adds the time for the next leg and points for the last one", () => {
    const run = new RushRun(PLAN);
    expect(run.secondsLeft).toBe(startSeconds + 15);
    expect(run.follow(at(10, 30), [gate(1)])).toEqual([{ type: "corner", number: 1, seconds: 20.1, points: 600 }]);
    expect(run.secondsLeft).toBeCloseTo(startSeconds + 15 - 10 + 20.1);
    expect(run.score).toEqual({ points: 600, corners: 1, metres: 300, seconds: 10 });
    expect(run.follow(at(11), [gate(2)])).toContainEqual({ type: "corner", number: 2, seconds: 25, points: 800 });
  });

  test("other events pass through untouched", () => {
    const near: RaceEvent = { type: "near-miss", count: 2 };
    expect(new RushRun(PLAN).follow(at(1), [near])).toEqual([near]);
  });

  test("ticks once a second when time is low, then ends the run once", () => {
    const run = new RushRun(PLAN);
    const heard: RaceEvent[] = [];
    for (let time = 0; time < startSeconds + 20; time += 0.25) heard.push(...run.follow(at(time), []));
    const ticks = heard.flatMap((event) => (event.type === "clock-low" ? [event.secondsLeft] : []));
    expect(ticks).toEqual(Array.from({ length: lowSeconds }, (_, i) => lowSeconds - i));
    expect(heard.filter(({ type }) => type === "time-up")).toEqual([{ type: "time-up", isCleared: false }]);
    expect(run).toMatchObject({ isOver: true, secondsLeft: 0 });
  });

  test("a corner reached in the very last frame still counts", () => {
    const run = new RushRun(PLAN);
    run.follow(at(startSeconds + 15 + 0.01), [gate(1)]);
    expect(run.isOver).toBe(false);
    expect(run.score.corners).toBe(1);
  });

  test("reaching every corner ends the run too", () => {
    const run = new RushRun(PLAN);
    const events = [1, 2, 3].flatMap((index) => run.follow(at(index), [gate(index), { type: "finish", racerId: 0, place: 1, seconds: 3, isPlayer: true }]));
    expect(events.at(-1)).toEqual({ type: "time-up", isCleared: true });
    expect(events.some(({ type }) => type === "finish")).toBe(false);
  });
});

describe("a rush on Russian Hill", () => {
  let city: City;
  let course: RushCourse;
  beforeAll(async () => {
    city = await loadRussianHill();
    course = planRush(city.network, { speed: "fast", seed: 3, closedEdges: new Set() })!;
  });

  function start(): Race {
    const setup = { traffic: "light", speed: "fast", rivals: 0, carId: "comet" } as const;
    const race = new Race({ city, route: course.route, setup, closedEdges: new Set(), playerName: "You" });
    while (race.phase === "countdown") race.update(FRAME, NO_INPUT);
    return race;
  }

  function crossJunction(race: Race, index: number, angle: number): RaceEvent[] {
    const { x, z, corner } = course.route.gates[index];
    const [dirX, dirZ] = [Math.sin(angle), -Math.cos(angle)];
    const reach = corner!.reachM + 3;
    const from = { x: x - dirX * reach, z: z - dirZ * reach };
    const speed = { vx: dirX * 30, vy: 0, vz: dirZ * 30, heading: angle, isGrounded: true };
    Object.assign(race.player.vehicle, { ...from, y: city.ground.heightAt(from.x, from.z, Infinity), ...speed });
    return Array.from({ length: 30 }, () => race.update(FRAME, NO_INPUT)).flat();
  }

  test("a corner counts from every side, on either of its streets", () => {
    for (const angle of [0, 0.5, 1, 1.5].map((share) => share * Math.PI - 0.15)) {
      expect(crossJunction(start(), 1, angle)).toContainEqual({ type: "gate", index: 1, total: course.plan.legs.length });
    }
  });

  test("driving through a later corner early does nothing and warns about nothing", () => {
    const events = crossJunction(start(), 3, 0);
    expect(events.some(({ type }) => type === "gate" || type === "course-alert")).toBe(false);
  });

  test("the distance shown is to the next corner, not to the end of the chain", () => {
    const { distanceLeft } = start().player;
    expect(distanceLeft).toBeGreaterThan(200);
    expect(distanceLeft).toBeLessThan(course.plan.legs[0].metres + 50);
  });

  test("the autopilot reaches corners until the clock runs out, and the car then stops", () => {
    const race = start();
    const run = new RushRun(course.plan);
    while (!run.isOver && race.time < 900) run.follow(race, race.update(FRAME, race.demoInput(FRAME)));
    expect(run.secondsLeft).toBe(0);
    expect(run.score.corners).toBeGreaterThan(8);
    expect(race.time).toBeGreaterThan(150);
    race.stopPlayer();
    expect(race.phase).toBe("finished");
    expect(race.player.finishTime).toBeCloseTo(race.time);
    for (let i = 0; i < 6 / FRAME; i++) race.update(FRAME, NO_INPUT);
    expect(race.player.car.speed).toBeLessThan(2);
  });
});
