import { expect, test } from "bun:test";
import settings from "../../../config/services.json";
import { findTrees } from "../../../server/survey/tree-finder";
import { packTrees, TreeSurvey } from "../../../src/world/tree-survey";

type Crown = { column: number; row: number; heightM: number; radius: number };

const SIZE = 80;

function canopyOf(crowns: readonly Crown[]) {
  const heights = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < heights.length; i++) {
    for (const { column, row, heightM, radius } of crowns) {
      const away = Math.hypot((i % SIZE) - column, Math.floor(i / SIZE) - row) / radius;
      if (away < 1) heights[i] = Math.max(heights[i], heightM * Math.sqrt(1 - away * away * 0.8));
    }
  }
  return { width: SIZE, height: SIZE, metresPerPixel: 1, heights };
}

test("finds each tree with its place, height and crown", () => {
  const crowns = [{ column: 20, row: 20, heightM: 18, radius: 7 }, { column: 55, row: 50, heightM: 9, radius: 4 }];
  const trees = findTrees(canopyOf(crowns), settings.canopy);
  expect(trees).toHaveLength(2);
  crowns.forEach(({ column, row, heightM, radius }, i) => {
    expect(Math.hypot(trees[i].column - column, trees[i].row - row)).toBeLessThan(1.5);
    expect(Math.abs(trees[i].heightM - heightM)).toBeLessThan(2);
    expect(Math.abs(trees[i].crownM - radius)).toBeLessThan(1.5);
  });
});

test("bushes and flat ground are not trees", () => {
  expect(findTrees(canopyOf([{ column: 30, row: 30, heightM: 2, radius: 5 }]), settings.canopy)).toEqual([]);
  expect(findTrees(canopyOf([]), settings.canopy)).toEqual([]);
});

test("a packed survey gives the same trees back", () => {
  const trees = [{ x: -1200.25, z: 88.5, heightM: 21.5, crownM: 6.4 }, { x: 4999.75, z: -4999, heightM: 3, crownM: 1.1 }];
  const survey = new TreeSurvey(new Uint8Array(packTrees(trees)).buffer);
  expect(survey.count).toBe(2);
  trees.forEach((tree, i) => {
    const found = survey.treeAt(i);
    for (const key of ["x", "z", "heightM", "crownM"] as const) expect(found[key]).toBeCloseTo(tree[key], 1);
  });
  expect(() => new TreeSurvey(new ArrayBuffer(7))).toThrow("damaged");
});
