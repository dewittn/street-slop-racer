import { describe, expect, test } from "bun:test";
import { insetBy } from "../../src/render/world/mansard-roof";
import { roofParts } from "../../src/render/world/roof-parts";
import type { Point } from "../../src/geo/projection";

const ringOf = (...corners: [number, number][]): Point[] => corners.map(([x, z]) => ({ x, z }));
const turned = (ring: Point[], angle: number) => ring.map(({ x, z }) => ({ x: x * Math.cos(angle) - z * Math.sin(angle), z: x * Math.sin(angle) + z * Math.cos(angle) }));
const box = ringOf([0, 0], [14, 0], [14, 8], [0, 8]);
const ell = ringOf([0, 0], [16, 0], [16, 8], [6, 8], [6, 15], [0, 15]);

describe("roofs over houses", () => {
  test("one ridge runs along a plain house, however it is turned", () => {
    for (const angle of [0, 0.4, 2.2]) {
      const parts = roofParts(turned(box, angle)) ?? [];
      expect(parts).toHaveLength(1);
      expect(parts[0].halfLength).toBeCloseTo(7, 3);
      expect(parts[0].halfWidth).toBeCloseTo(4, 3);
      expect(Math.abs(parts[0].along.x * Math.cos(angle) + parts[0].along.z * Math.sin(angle))).toBeCloseTo(1, 3);
    }
  });

  test("a wing gets its own ridge, which stops at the main one", () => {
    const [body, wing] = roofParts(ell) ?? [];
    expect([body.halfLength, body.halfWidth]).toEqual([8, 4]);
    expect(wing.isWing).toBe(true);
    expect(wing.halfWidth).toBeCloseTo(3, 3);
    expect(wing.centre.z - wing.halfLength).toBeCloseTo(4, 3);
    expect(wing.centre.z + wing.halfLength).toBeCloseTo(15, 3);
  });

  test("a round building gets no pitched roof", () => {
    const round = Array.from({ length: 14 }, (_, i) => ({ x: Math.cos((i / 14) * Math.PI * 2) * 9, z: Math.sin((i / 14) * Math.PI * 2) * 9 }));
    expect(roofParts(round)).toBeUndefined();
  });
});

test("a mansard leans in on the open sides and stays upright against a neighbour", () => {
  const inner = insetBy(box, [1, 0, 1, 1]);
  expect(inner[0]).toEqual({ x: 1, z: 1 });
  expect(inner[1]).toEqual({ x: 14, z: 1 });
  expect(inner[2]).toEqual({ x: 14, z: 7 });
});
