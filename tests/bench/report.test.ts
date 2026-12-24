import { expect, test } from "bun:test";
import { spreadOf } from "../../src/bench/report";

test("the spread names the middle, the slow and the slowest frame, in any order", () => {
  const samples = Array.from({ length: 100 }, (_, index) => 100 - index);
  expect(spreadOf(samples)).toEqual({ median: 51, p95: 96, worst: 100 });
});

test("one frame is its own spread", () => {
  expect(spreadOf([7])).toEqual({ median: 7, p95: 7, worst: 7 });
});

test("no frames can't be summed up", () => {
  expect(() => spreadOf([])).toThrow("no frames");
});
