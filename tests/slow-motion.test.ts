import { expect, test } from "bun:test";
import { SlowMotion } from "../src/app/slow-motion";
import type { RaceEvent } from "../src/sim/types";

const crash = (changes: object) =>
  ({ type: "crash", racerId: 0, at: { x: 0, y: 0, z: 0 }, velocity: { x: 0, z: 0 }, severity: 1, isWreck: true, isPlayer: true, ...changes }) as RaceEvent;

test("time slows for the player's own wreck and then returns to normal", () => {
  const motion = new SlowMotion();
  expect(motion.scale(0.01)).toBe(0.01);
  motion.watch([crash({ isPlayer: false }), crash({ isWreck: false })]);
  expect(motion.scale(0.01)).toBe(0.01);
  motion.watch([crash({})]);
  expect(motion.scale(0.01)).toBeCloseTo(0.003, 6);
  for (let i = 0; i < 100; i++) motion.scale(0.01);
  expect(motion.scale(0.01)).toBeCloseTo(0.01, 6);
});

test("a takedown by the player gets a shorter, gentler beat", () => {
  const takedown = (isByPlayer: boolean) => ({ type: "takedown", isByPlayer }) as RaceEvent;
  const motion = new SlowMotion();
  motion.watch([takedown(false)]);
  expect(motion.scale(0.01)).toBe(0.01);
  motion.watch([takedown(true)]);
  const slowed = motion.scale(0.01);
  expect(slowed).toBeLessThan(0.006);
  expect(slowed).toBeGreaterThan(0.004);
  for (let i = 0; i < 75; i++) motion.scale(0.01);
  expect(motion.scale(0.01)).toBeCloseTo(0.01, 6);
});
