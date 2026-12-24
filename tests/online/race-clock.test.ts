import { describe, expect, test } from "bun:test";
import settings from "../../config/online.json";
import physics from "../../config/physics.json";
import { RaceClock } from "../../src/online/race-clock";

const { startAhead, wantedSpare, jumpAt, settleSteps } = settings.clock;
const FRAME = 1 / 60;
const STEPS_PER_FRAME = Math.round(FRAME / physics.stepSeconds);

describe("staying just ahead of the server", () => {
  test("stands still until the race has started", () => {
    const clock = new RaceClock();
    clock.sync(0);
    expect(clock.advance(FRAME)).toBe(0);
    clock.sync(4);
    expect(clock.step).toBe(4 + startAhead);
    expect(clock.advance(FRAME)).toBe(STEPS_PER_FRAME);
  });

  test("runs faster when its controls arrive late, and slower when they arrive too early", () => {
    const [late, early] = [new RaceClock(), new RaceClock()];
    late.sync(10, wantedSpare - 10);
    early.sync(10, wantedSpare + 20);
    expect(late.pace).toBeGreaterThan(1);
    expect(early.pace).toBeLessThan(1);
  });

  test("jumps after a long stop, but only once until it moves again", () => {
    const clock = new RaceClock();
    clock.sync(10, wantedSpare);
    clock.advance(FRAME);
    const before = clock.step;
    clock.sync(10 + settleSteps, -jumpAt * 2);
    const after = clock.step;
    expect(after - before).toBe(wantedSpare + jumpAt * 2);
    clock.sync(10 + settleSteps * 3, -jumpAt * 4);
    expect(clock.step).toBe(after);
  });
});
