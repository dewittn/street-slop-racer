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
const { startSeconds, lowSeconds, cruise } = tuning.clock;
const { flatOut, multiplier: bonus } = tuning;
const plain = { multiplier: 1, isFlatOut: false };

function at(time: number, speed = 0): Pick<RaceView, "time" | "player"> {
  return { time, player: { vehicle: { vx: speed, vz: 0 } } } as Pick<RaceView, "time" | "player">;
}

function gate(index: number): RaceEvent {
  return { type: "gate", index, total: PLAN.legs.length };
}

describe("the clock and the score", () => {
  test("a corner adds the time for the next leg and points for the last one", () => {
    const run = new RushRun(PLAN, "fast");
    expect(run.secondsLeft).toBe(startSeconds + 15);
    expect(run.follow(at(10, 30), [gate(1)])).toEqual([{ type: "corner", number: 1, seconds: 20.1, points: 600, ...plain }]);
    expect(run.secondsLeft).toBeCloseTo(startSeconds + 15 - 10 + 20.1);
    expect(run.score).toEqual({ points: 600, corners: 1, metres: 300, seconds: 10 });
    expect(run.follow(at(11), [gate(2)])).toContainEqual({ type: "corner", number: 2, seconds: 25, points: 800, ...plain });
  });

  test("other events pass through untouched", () => {
    const near: RaceEvent = { type: "near-miss", count: 2 };
    expect(new RushRun(PLAN, "fast").follow(at(1), [near])).toEqual([near]);
  });

  test("a corner taken flat out gives extra time and points", () => {
    const [corner] = new RushRun(PLAN, "fast").follow(at(10, cruise.fast), [gate(1)]);
    expect(corner).toMatchObject({ seconds: 20.1 + flatOut.seconds, points: 600 + flatOut.points, isFlatOut: true });
    const [slower] = new RushRun(PLAN, "extreme").follow(at(10, cruise.extreme * flatOut.cruiseShare - 1), [gate(1)]);
    expect(slower).toMatchObject({ isFlatOut: false });
  });

  test("near misses and drifts multiply the next corner's points, once", () => {
    const run = new RushRun(PLAN, "fast");
    run.follow(at(1), [{ type: "near-miss", count: 1 }, { type: "drift-end", score: 300, seconds: 1 }]);
    const multiplier = 1 + bonus.nearMiss + bonus.drift;
    expect(run.multiplier).toBeCloseTo(multiplier);
    expect(run.follow(at(2), [gate(1)])).toMatchObject([{ points: Math.round(60 * multiplier) * 10, multiplier }]);
    expect(run.multiplier).toBe(1);
  });

  test("a banked chain adds its points, and a lost one doesn't", () => {
    const run = new RushRun(PLAN, "fast");
    const chain = { type: "chain-end", moves: 3, multiplier: 3, score: 1350, boost: 0.1 } as const;
    run.follow(at(1), [{ ...chain, isBanked: false }]);
    expect(run.score.points).toBe(0);
    run.follow(at(2), [{ ...chain, isBanked: true }]);
    expect(run.score.points).toBe(1350);
  });

  test("the multiplier has a limit, and the player's own wreck loses it", () => {
    const run = new RushRun(PLAN, "fast");
    const wreck = { type: "crash", isWreck: true, isPlayer: true } as RaceEvent;
    run.follow(at(1), Array.from({ length: 50 }, (): RaceEvent => ({ type: "near-miss", count: 1 })));
    expect(run.multiplier).toBe(bonus.most);
    run.follow(at(2), [{ ...wreck, isPlayer: false } as RaceEvent]);
    expect(run.multiplier).toBe(bonus.most);
    run.follow(at(3), [wreck]);
    expect(run.multiplier).toBe(1);
  });

  test("ticks once a second when time is low, then ends the run once", () => {
    const run = new RushRun(PLAN, "fast");
    const heard: RaceEvent[] = [];
    for (let time = 0; time < startSeconds + 20; time += 0.25) heard.push(...run.follow(at(time), []));
    const ticks = heard.flatMap((event) => (event.type === "clock-low" ? [event.secondsLeft] : []));
    expect(ticks).toEqual(Array.from({ length: lowSeconds }, (_, i) => lowSeconds - i));
    expect(heard.filter(({ type }) => type === "time-up")).toEqual([{ type: "time-up", isCleared: false }]);
    expect(run).toMatchObject({ isOver: true, secondsLeft: 0 });
  });

  test("a corner reached in the very last frame still counts", () => {
    const run = new RushRun(PLAN, "fast");
    run.follow(at(startSeconds + 15 + 0.01), [gate(1)]);
    expect(run.isOver).toBe(false);
    expect(run.score.corners).toBe(1);
  });

  test("reaching every corner ends the run too", () => {
    const run = new RushRun(PLAN, "fast");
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
    course = planRush(city.network, { speed: "fast", traffic: "light", seed: 3, closedEdges: new Set() })!;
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

  function standAt(race: Race, index: number): RaceEvent[] {
    const { x, z } = course.route.gates[index];
    Object.assign(race.player.vehicle, { x, z, y: city.ground.heightAt(x, z, city.ground.terrain.at(x, z)), vx: 0, vy: 0, vz: 0, isGrounded: true });
    return Array.from({ length: 5 }, () => race.update(FRAME, NO_INPUT)).flat();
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

  test("reaching the last corner of the chain ends the run without a finish line", () => {
    const race = start();
    const run = new RushRun(course.plan, "fast");
    const heard = course.plan.legs.flatMap((_, i) => run.follow({ time: i, player: race.player }, standAt(race, i + 1)));
    expect(run.score.corners).toBe(course.plan.legs.length);
    expect(heard.at(-1)).toEqual({ type: "time-up", isCleared: true });
    race.stopPlayer();
    race.update(FRAME, NO_INPUT);
    expect(race.player.nextGate).toBeLessThan(course.route.gates.length);
  });

  test("the autopilot reaches corners until the clock runs out, and the car then stops", () => {
    const race = start();
    const run = new RushRun(course.plan, "fast");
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
