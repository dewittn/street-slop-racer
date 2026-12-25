import { describe, expect, test } from "bun:test";
import { insetRings } from "../../src/render/world/mansard-roof";
import { isInsideRing, signedArea } from "../../src/geo/polygon";
import type { Point } from "../../src/geo/projection";

const DEPTH_M = 1.25;
const ringOf = (...corners: [x: number, z: number][]): Point[] => corners.map(([x, z]) => ({ x, z }));
const insetsOf = (rings: Point[][]) => insetRings(rings, rings.map((ring) => ring.map(() => DEPTH_M)));
const block = ringOf([0, 0], [20, 0], [20, 20], [0, 20]);

describe("the top of a mansard roof", () => {
  test("lies one slope inside the walls", () => {
    expect(signedArea(insetsOf([block])[0])).toBeCloseTo((20 - 2 * DEPTH_M) ** 2, 3);
  });

  test("stays inside when a wing is narrower than two slopes", () => {
    const winged = ringOf([0, 0], [20, 0], [20, 9], [32, 9], [32, 11], [20, 11], [20, 20], [0, 20]);
    const [top] = insetsOf([winged]);
    expect(top.every((corner) => isInsideRing(corner, winged))).toBe(true);
    expect(signedArea(top)).toBeGreaterThan(300);
    expect(signedArea(top)).toBeLessThan(signedArea(winged));
  });

  test("leaves room around a courtyard right behind the wall", () => {
    const yard = ringOf([1, 5], [1, 15], [10, 15], [10, 5]);
    const [top, edge] = insetsOf([block, yard]);
    expect(edge.every((corner) => isInsideRing(corner, top))).toBe(true);
  });
});
