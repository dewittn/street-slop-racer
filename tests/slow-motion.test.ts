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

test("a takedown slows time for longer than a wreck, whoever was taken down", () => {
  const takedown = (changes: object) => ({ type: "takedown", isByPlayer: false, isOfPlayer: false, ...changes }) as RaceEvent;
  const secondsSlowed = (events: RaceEvent[]) => {
    const motion = new SlowMotion();
    motion.watch(events);
    let seconds = 0;
    while (motion.scale(0.01) < 0.0099) seconds += 0.01;
    return seconds;
  };
  const [wreck, mine, theirs] = [[crash({})], [takedown({ isByPlayer: true })], [crash({}), takedown({ isOfPlayer: true })]].map(secondsSlowed);
  expect(mine).toBeGreaterThan(wreck * 2);
  expect(theirs).toBe(mine);
  expect(secondsSlowed([takedown({})])).toBe(0);
});
