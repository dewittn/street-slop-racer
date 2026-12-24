import { expect, test } from "bun:test";
import { RunClock } from "../../src/sim/run-clock";

test("the clock counts down to zero and stops there", () => {
  const clock = new RunClock({ seconds: 5, lowSeconds: 2 });
  expect(clock.pass(1.5)).toBe(1.5);
  expect(clock.pass(2)).toBe(0.5);
  expect(clock.secondsLeft).toBe(3);
  clock.pass(60);
  expect(clock.secondsLeft).toBe(0);
});

test("it ticks once for each second that begins while time is low", () => {
  const clock = new RunClock({ seconds: 5, lowSeconds: 2 });
  const ticksAt = (time: number) => (clock.pass(time), clock.ticks());
  expect([ticksAt(1), clock.isLow]).toEqual([[], false]);
  expect([ticksAt(3), clock.isLow]).toEqual([[{ type: "clock-low", secondsLeft: 2 }], true]);
  expect(ticksAt(3.5)).toEqual([]);
  expect(ticksAt(4.1)).toEqual([{ type: "clock-low", secondsLeft: 1 }]);
});
