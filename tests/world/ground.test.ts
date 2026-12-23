import { describe, expect, test } from "bun:test";
import type { City } from "../../src/world/city";
import { flatCity, way } from "../flat-world";

const UNDER = way(1, { highway: "residential" }, [{ x: -200, z: 0, node: 1 }, { x: 200, z: 0, node: 2 }]);
const HIGHWAY = { highway: "motorway", lanes: "4" };
const STRIDE_M = 0.5;

describe("a bridge made of several pieces", () => {
  const city = flatCity(
    [
      UNDER,
      way(2, HIGHWAY, [{ x: 0, z: -450, node: 3 }, { x: 0, z: -150, node: 4 }]),
      way(3, HIGHWAY, [{ x: 0, z: -150, node: 4 }, { x: 0, z: -80, node: 5 }]),
      way(4, { ...HIGHWAY, bridge: "yes" }, [{ x: 0, z: -80, node: 5 }, { x: 0, z: 80, node: 6 }]),
      way(5, HIGHWAY, [{ x: 0, z: 80, node: 6 }, { x: 0, z: 450, node: 7 }]),
    ],
    [],
  );

  test.each([-5, 0, 5])("has no steps where the pieces meet, %d m from the middle", (x) => {
    const heights = heightsAlong(city, x);
    const steps = heights.slice(1).map((height, i) => Math.abs(height - heights[i]));
    expect(Math.max(...heights)).toBeGreaterThan(6);
    expect(Math.max(...steps)).toBeLessThan(0.1 * STRIDE_M + 0.02);
  });
});

test("a bend between two raised pieces has no hole on its outside", () => {
  const { ground } = flatCity(
    [
      UNDER,
      way(2, { ...HIGHWAY, bridge: "yes" }, [{ x: -300, z: -300, node: 3 }, { x: 0, z: 0, node: 4 }]),
      way(3, { ...HIGHWAY, bridge: "yes" }, [{ x: 0, z: 0, node: 4 }, { x: 300, z: -300, node: 5 }]),
    ],
    [],
  );
  const middle = ground.heightAt(0, 0, Infinity);
  expect(middle).toBeGreaterThan(6);
  expect(ground.heightAt(0, 4, Infinity)).toBeCloseTo(middle, 0);
});

function heightsAlong({ ground }: City, x: number): number[] {
  const heights: number[] = [];
  let y = 0;
  for (let z = -440; z <= 0; z += STRIDE_M) heights.push((y = ground.heightAt(x, z, y)));
  return heights;
}
