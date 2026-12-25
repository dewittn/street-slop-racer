import { expect, test } from "bun:test";
import { finish, inSteps } from "../src/steps";

test("work in steps stops after every batch and gives the same result", () => {
  const steps = inSteps([1, 2, 3, 4, 5], 2, (number) => number * 10);
  expect(steps.next()).toEqual({ done: false, value: undefined });
  expect(finish(steps)).toEqual([10, 20, 30, 40, 50]);
  expect(finish(inSteps([], 2, String))).toEqual([]);
});
