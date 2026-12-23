import { describe, expect, test } from "bun:test";
import settings from "../../config/rivals.json";
import { findGap, type Blocker } from "../../src/sim/gap-finder";

const { gaps } = settings;
const driving = { offset: 0, speed: 45, reach: 5, braking: 17 };
const stopped = (side: number, ahead: number): Blocker => ({ side, ahead, speed: 0 });

describe("finding a way through traffic", () => {
  test("goes straight on when the road is clear", () => expect(findGap([], driving)).toEqual({ offset: 0, speed: Infinity }));

  test("moves over for a car ahead, just as far as it needs to", () => {
    const { offset, speed } = findGap([stopped(0, 60)], driving);
    expect(Math.abs(offset)).toBeGreaterThanOrEqual(gaps.roomyM - 0.01);
    expect(Math.abs(offset)).toBeLessThan(gaps.roomyM + gaps.stepM * 2);
    expect(speed).toBe(Infinity);
  });

  test("squeezes between two lanes, but not at full speed", () => {
    const lanes = [-2.1, 2.1].flatMap((side) => [30, 40, 50].map((ahead) => stopped(side, ahead)));
    const { offset, speed } = findGap(lanes, { ...driving, reach: 3.5, speed: 80 });
    expect(Math.abs(offset)).toBeLessThan(0.2);
    expect(speed).toBeLessThanOrEqual(gaps.squeezeSpeed);
    expect(speed).toBeGreaterThan(20);
  });

  test("slows down in time when every lane is taken", () => {
    const wall = [-3.4, 0, 3.4].map((side) => stopped(side, 50));
    const { speed } = findGap(wall, driving);
    expect(speed ** 2).toBeLessThanOrEqual(2 * driving.braking * 50);
    expect(findGap(wall.map((car) => ({ ...car, ahead: 5 })), driving).speed).toBeLessThan(speed);
  });

  test("pulls out from behind a car it is following", () => {
    const { offset } = findGap([{ side: 0, ahead: 6, speed: 9 }], { ...driving, speed: 9.5 });
    expect(Math.abs(offset)).toBeGreaterThan(gaps.tightM - gaps.stepM);
  });
});
