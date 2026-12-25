import { expect, test } from "bun:test";
import { SpareTime } from "../../src/app/spare-time";
import { Idle } from "./idle";

test("work goes on whenever there's time, until it's done", () => {
  const idle = new Idle();
  let left = 3;
  const spareTime = new SpareTime(() => --left === 0, idle.when);
  spareTime.wake();
  spareTime.wake();
  expect(idle.pass()).toBe(1);
  expect(left).toBe(2);
  idle.passAll();
  expect(left).toBe(0);
  expect(idle.pass()).toBe(0);
});

test("work rests when it's told to and can be woken again", () => {
  const idle = new Idle();
  let count = 0;
  const spareTime = new SpareTime(() => ++count > 5, idle.when);
  spareTime.wake();
  spareTime.rest();
  expect(idle.pass()).toBe(0);
  spareTime.wake();
  expect(idle.pass()).toBe(1);
  expect(count).toBe(1);
});
