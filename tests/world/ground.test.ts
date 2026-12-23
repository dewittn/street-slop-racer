import { describe, expect, test } from "bun:test";
import { Polyline } from "../../src/geo/polyline";
import type { City } from "../../src/world/city";
import { Ground } from "../../src/world/ground";
import { flatCity, flatTerrain, way } from "../flat-world";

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

describe("a deck and the land over it", () => {
  const line = new Polyline([{ x: -100, z: 0 }, { x: 100, z: 0 }]);
  const { edges } = flatCity([way(1, HIGHWAY, [{ x: -100, z: 0, node: 1 }, { x: 100, z: 0, node: 2 }])], []).network;
  const on = (deckY: number, landY: number) => {
    const terrain = flatTerrain();
    terrain.heights.fill(landY);
    return new Ground(terrain, [{ edge: edges[0], line, heights: [deckY, deckY], step: line.length, isSolid: [false, false] }]);
  };

  test("a little land that covers a road doesn't lift the car", () => {
    expect(on(0, 0.6).heightAt(0, 0, 0)).toBe(0);
  });

  test("a car in a cutting stays on the road, and one on the bank stays on the bank", () => {
    const cutting = on(-5, 0);
    expect(cutting.heightAt(0, 0, -5)).toBe(-5);
    expect(cutting.heightAt(0, 0, 0)).toBe(0);
  });

  test("a car just above a road that lies a metre below the land stays on the road", () => {
    for (const landY of [0.95, 1.1, 1.5]) expect(on(0, landY).heightAt(0, 0, 0.1)).toBe(0);
  });

  test("the road below the land can be found, and one above it isn't below", () => {
    expect(on(-5, 0).deckBelow(0, 0, 0)).toBe(-5);
    expect(on(5, 0).deckBelow(0, 0, 0)).toBeUndefined();
    expect(on(-5, 0).deckBelow(0, 60, 0)).toBeUndefined();
  });
});

function heightsAlong({ ground }: City, x: number): number[] {
  const heights: number[] = [];
  let y = 0;
  for (let z = -440; z <= 0; z += STRIDE_M) heights.push((y = ground.heightAt(x, z, y)));
  return heights;
}
