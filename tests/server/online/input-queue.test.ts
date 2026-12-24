import { describe, expect, test } from "bun:test";
import settings from "../../../config/online.json";
import physics from "../../../config/physics.json";
import { InputQueue } from "../../../server/online/input-queue";
import { NO_INPUT } from "../../../src/sim/vehicle";

const GO = { ...NO_INPUT, throttle: 1 };
const LEFT = { ...NO_INPUT, steer: -1 };
const FORGET = settings.input.forgetAfterSeconds / physics.stepSeconds;

describe("controls waiting for their step", () => {
  test("each step gets the controls meant for it", () => {
    const queue = new InputQueue();
    queue.push(5, 2, GO, 0);
    queue.push(7, 1, LEFT, 0);
    expect([4, 5, 6, 7].map((step) => queue.take(step))).toEqual([NO_INPUT, GO, GO, LEFT]);
    expect(queue.spareAt(4)).toBe(3);
  });

  test("a short gap keeps the last controls, a long one lets go of the pedals", () => {
    const queue = new InputQueue();
    queue.push(1, 1, GO, 0);
    queue.take(1);
    expect(queue.take(5)).toEqual(GO);
    expect(queue.take(Math.ceil(2 + FORGET) + 1)).toEqual(NO_INPUT);
  });

  test("controls that come too late, or from far ahead, are dropped but still count for the clock", () => {
    const queue = new InputQueue();
    expect(queue.spareAt(50)).toBeUndefined();
    queue.push(10, 2, GO, 50);
    expect(queue.take(51)).toEqual(NO_INPUT);
    expect(queue.spareAt(50)).toBe(-39);
    queue.push(51 + settings.input.mostStepsAhead + 1, 1, GO, 50);
    expect(queue.take(51 + settings.input.mostStepsAhead + 1)).toEqual(NO_INPUT);
  });

  test("a browser that jumps back in time replaces what it sent", () => {
    const queue = new InputQueue();
    queue.push(10, 4, GO, 0);
    queue.push(10, 4, LEFT, 0);
    expect(queue.take(12)).toEqual(LEFT);
  });
});
