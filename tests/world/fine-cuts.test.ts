import { expect, test } from "bun:test";
import settings from "../../config/road-grades.json";
import { FineCuts } from "../../src/world/fine-cuts";

const { pieces } = settings.slopes;
const CELL = 7;
const across = Float32Array.from({ length: (pieces + 1) ** 2 }, (_, i) => (i % (pieces + 1)) / pieces);

test("only a cell that was cut is lower", () => {
  const cuts = new FineCuts(10);
  cuts.set(CELL, across);
  expect(cuts.has(CELL)).toBe(true);
  expect(cuts.has(CELL + 1)).toBe(false);
  expect(cuts.depthAt(CELL + 1, 0.5, 0.5)).toBe(0);
  expect(cuts.size).toBe(1);
});

test("the depth changes evenly between points, right up to the edges", () => {
  const cuts = new FineCuts(10);
  cuts.set(CELL, across);
  for (const share of [0, 0.03, 0.5, 0.77, 1]) expect(cuts.depthAt(CELL, share, 1 - share)).toBeCloseTo(share, 5);
});
