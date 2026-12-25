import { beforeAll, describe, expect, test } from "bun:test";
import { NO_INPUT } from "../../src/sim/vehicle";
import { requestDerby } from "../../src/course/derby";
import { requestFreeDrive } from "../../src/course/free-drive";
import { FIRST_PARKED_ID } from "../../src/world/parked-cars";
import { gameOn, hillCourse, streetsOf, type HillCourse } from "../hill-race";
import { loadRussianHill } from "../russian-hill";
import { RULES, TwoComputers } from "./two-computers";

const ME = 0;
const BEN = 1;
const COUNTDOWN_STEPS = 420;
const at = (sorted: readonly number[], share: number) => sorted[Math.floor((sorted.length - 1) * share)];
let course: HillCourse;

beforeAll(async () => {
  course = hillCourse(await loadRussianHill(), false);
});

describe("a race that runs on another computer", () => {
  test.each([1, 30, 80])("your own car is where the server has it, %i ms away", (delay) => {
    const both = new TwoComputers(course, delay);
    both.run(12);
    const errors = both.errorsOf(ME, COUNTDOWN_STEPS);
    expect(errors.length).toBeGreaterThan(300);
    expect(at(errors, 0.9)).toBeLessThan(0.05);
  });

  test("reacts to your pedals before the server can answer", () => {
    const both = new TwoComputers(course, 150);
    both.pilot = () => NO_INPUT;
    both.run(5);
    const standing = both.client!.player.vehicle.forwardSpeed;
    both.pilot = () => ({ ...NO_INPUT, throttle: 1 });
    both.run(0.12);
    expect(both.client!.player.vehicle.forwardSpeed).toBeGreaterThan(standing + 0.4);
  });

  test("shows the others close to where they are", () => {
    const both = new TwoComputers(course, 30);
    both.run(12);
    expect(at(both.errorsOf(BEN, COUNTDOWN_STEPS), 0.9)).toBeLessThan(1);
  });

  test("a parked car you ram is gone on both sides, and you stay where the server has you", () => {
    const both = new TwoComputers(course, 80);
    both.pilot = () => ({ ...NO_INPUT, throttle: 1 });
    const isParkedCar = (id: number) => id >= FIRST_PARKED_ID;
    for (let i = 0; i < 40 && ![...both.race.brokenProps].some(isParkedCar); i++) both.run(1);
    both.run(1);
    const gone = [...both.race.brokenProps].filter(isParkedCar);
    const seenGone = [...both.client!.brokenProps].filter(isParkedCar);
    expect(seenGone.length).toBeGreaterThan(0);
    expect(gone.slice(0, seenGone.length)).toEqual(seenGone);
    expect(at(both.errorsOf(ME, COUNTDOWN_STEPS), 0.9)).toBeLessThan(0.05);
  });

  test("damage shows on your screen as the server counts it", () => {
    const both = new TwoComputers(course, 30, { traffic: "heavy" }, { ...RULES, takesDamage: true });
    const isHurt = () => both.race.player.vehicle.damage > 0;
    for (let i = 0; i < 40 && !isHurt(); i++) both.run(1);
    expect(isHurt()).toBe(true);
    expect(both.client!.takesDamage).toBe(true);
    both.pilot = () => ({ ...NO_INPUT, brake: 1 });
    both.run(4);
    expect(both.client!.player.vehicle.damage).toBeCloseTo(both.race.player.vehicle.damage);
    expect(both.shown.flatMap(({ events }) => events).some(({ type }) => type === "damage")).toBe(true);
  });

  test("stands still on the line until the server starts, then counts down once", () => {
    const both = new TwoComputers(course, 30);
    both.run(0.1);
    expect(both.client!.phase).toBe("countdown");
    expect(both.client!.time).toBe(0);
    both.run(6);
    const news = both.shown.flatMap(({ events }) => events.map(({ type }) => type));
    expect(news.filter((type) => type === "count")).toHaveLength(3);
    expect(news.filter((type) => type === "go")).toHaveLength(1);
    expect(both.client!.phase).toBe("racing");
    expect(both.client!.time).toBeGreaterThan(1);
  });

  test("the viewer comes first and is the only player", () => {
    const both = new TwoComputers(course, 1);
    both.run(0.5);
    const { racers, player } = both.client!;
    expect(racers[0]).toBe(player);
    expect(racers.map(({ isPlayer }) => isPlayer)).toEqual([true, false, false]);
  });

  test("a wreck and a trip back to the course look the same on both sides", () => {
    const both = new TwoComputers(course, 30);
    both.run(8);
    both.client!.respawn();
    both.run(1);
    expect(at(both.errorsOf(ME, COUNTDOWN_STEPS + 600), 0.5)).toBeLessThan(0.05);
    expect(both.shown.flatMap(({ events }) => events).filter(({ type }) => type === "respawn")).not.toHaveLength(0);
  });

  test("traffic keeps moving, and cars that left are forgotten", () => {
    const both = new TwoComputers(course, 30, { traffic: "heavy" });
    both.run(6);
    const real = new Map(both.race.traffic.map((car) => [car.id, car]));
    const gone = both.client!.traffic.filter(({ id }) => !real.has(id));
    expect(both.client!.traffic.length).toBeGreaterThan(real.size * 0.8);
    expect(gone.length).toBeLessThan(real.size * 0.1);
    const errors = both.client!.traffic.flatMap(({ id, x, z }) => (real.has(id) ? [Math.hypot(real.get(id)!.x - x, real.get(id)!.z - z)] : [])).sort((a, b) => a - b);
    expect(at(errors, 0.9)).toBeLessThan(2);
  });

  test("another person's horn is heard, a computer rival's lean is not made up", () => {
    const both = new TwoComputers(course, 1);
    both.run(0.5);
    both.host.ready(1);
    both.host.drive(1, { type: "drive", race: 1, from: 80, steps: 60, input: { ...NO_INPUT, horn: true } });
    both.run(1);
    const horns = both.shown.flatMap(({ events }) => events).filter(({ type }) => type === "horn");
    expect(horns).toEqual([{ type: "horn", racerId: BEN }]);
  });
});

describe("the other games, on another computer", () => {
  test("a derby shows the server's clock and everyone's score", () => {
    const both = new TwoComputers(gameOn(course.city, requestDerby(streetsOf(course.city, "light"), 30)!), 30, { rivals: 0 });
    both.run(6);
    const { run, racers } = both.client!;
    const shown = run!;
    expect(shown.game).toBe("derby");
    expect(shown.clock.secondsLeft).toBeCloseTo(90 - both.race.time, 0);
    const standing = { time: both.race.time, player: { vehicle: { vx: 0, vz: 0 } } } as never;
    both.runs[BEN].follow(standing, [{ type: "ram", count: 1 }, { type: "ram", count: 2 }]);
    both.run(0.2);
    expect(both.client!.run).toBe(shown);
    expect(racers.find(({ id }) => id === BEN)!.score).toBe(2);
  });

  test("a free drive sets off without a countdown", () => {
    const both = new TwoComputers(gameOn(course.city, requestFreeDrive(streetsOf(course.city), 30)!), 30, { rivals: 0 });
    both.run(2);
    expect(both.client!.phase).toBe("racing");
    expect(both.client!.run).toBeUndefined();
    expect(both.client!.player.vehicle.forwardSpeed).toBeGreaterThan(8);
    expect(at(both.errorsOf(ME), 0.9)).toBeLessThan(0.3);
    expect(both.shown.flatMap(({ events }) => events).filter(({ type }) => type === "count" || type === "go")).toEqual([]);
  });
});
