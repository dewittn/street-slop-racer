import { describe, expect, test } from "bun:test";
import { simplified } from "../../src/geo/simplify";

describe("simplified", () => {
  test("drops points closer to the line than the tolerance and keeps the rest", () => {
    const [start, wobble, corner, end] = [{ x: 0, z: 0 }, { x: 50, z: 1 }, { x: 100, z: 0 }, { x: 100, z: 80 }];
    expect(simplified([start, wobble, corner, end], 2)).toEqual([start, corner, end]);
    expect(simplified([start, wobble, corner, end], 0.5)).toEqual([start, wobble, corner, end]);
  });

  test("keeps the far side of a loop", () => {
    const loop = [{ x: 0, z: 0 }, { x: 40, z: 0 }, { x: 40, z: 40 }, { x: 0, z: 40 }, { x: 0, z: 0 }];
    expect(simplified(loop, 2)).toEqual(loop);
  });
});
