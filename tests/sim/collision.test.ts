import { describe, expect, test } from "bun:test";
import { SpatialGrid } from "../../src/geo/spatial-grid";
import { collideBodies, collideWithWalls, firstRams, type Body } from "../../src/sim/collision";
import type { Wall } from "../../src/world/city";
import { insertWall } from "../../src/world/walls";

const body = (changes: Partial<Body>): Body => ({ x: 0, y: 0, z: 0, heading: 0, vx: 0, vz: 0, yawRate: 0, ...changes });

function wallAt(minY: number, maxY: number): SpatialGrid<Wall> {
  const grid = new SpatialGrid<Wall>(12);
  insertWall(grid, { a: { x: -20, z: -2 }, b: { x: 20, z: -2 }, minY, maxY, kind: "building" });
  return grid;
}

describe("walls", () => {
  test("stop a car and push it out", () => {
    const car = body({ vz: -20 });
    const impact = collideWithWalls(car, wallAt(-1, 10));
    expect(impact?.speed).toBe(20);
    expect(impact?.directness).toBe(1);
    expect(car.vz).toBeGreaterThan(0);
    expect(car.z).toBeCloseTo(0.3, 5);
  });

  test("ignore cars above or below", () => {
    expect(collideWithWalls(body({ vz: -20 }), wallAt(5, 10))).toBeUndefined();
    expect(collideWithWalls(body({ vz: -20, y: 12 }), wallAt(-1, 10))).toBeUndefined();
  });

  test("a glancing hit keeps most of the speed", () => {
    const car = body({ vz: -4, vx: 30, heading: Math.PI / 2, z: -1.2 });
    const impact = collideWithWalls(car, wallAt(-1, 10));
    expect(impact?.directness).toBeLessThan(0.2);
    expect(car.vx).toBeGreaterThan(26);
  });
});

describe("cars", () => {
  const loose = (mass: number) => ({ mass, steadiness: 0 });

  test("share momentum, and the heavier car keeps more speed", () => {
    const heavy = body({ z: 4, vz: -20 });
    const light = body({ z: 0 });
    const impact = collideBodies(heavy, loose(2400), light, loose(1200));
    expect(impact?.speed).toBe(20);
    expect(heavy.vz * 2400 + light.vz * 1200).toBeCloseTo(-20 * 2400, 4);
    expect(light.vz).toBeLessThan(heavy.vz);
  });

  test("a steady car is not thrown off its line when it clips another", () => {
    const clip = (steadiness: number) => {
      const car = body({ x: 1.2, z: 4.4, vz: -50 });
      const other = body({});
      collideBodies(car, { mass: 1250, steadiness }, other, loose(1450));
      return { sideways: Math.abs(car.vx), spin: Math.abs(car.yawRate), other };
    };
    expect(clip(0.75).sideways).toBeCloseTo(clip(0).sideways / 4, 5);
    expect(clip(0.75).spin).toBeCloseTo(clip(0).spin / 4, 5);
    expect(clip(0.75).other).toEqual(clip(0).other);
  });

  test("the one that moves across the road did the hitting, even when it's ahead", () => {
    const north = { x: 0, z: -1 };
    const straight = body({ x: 1.8, vz: -50 });
    for (const z of [-1.5, 0, 1.5]) {
      const swerving = body({ z, vx: 6, vz: -54 });
      expect(firstRams(swerving, straight, north)).toBe(true);
      expect(firstRams(straight, swerving, north)).toBe(false);
    }
  });

  test("the faster one did the hitting when they touch end to end", () => {
    const [behind, ahead] = [body({ z: 4.5, vz: -60 }), body({ vz: -50 })];
    expect(firstRams(behind, ahead, { x: 0, z: -1 })).toBe(true);
    expect(firstRams(ahead, behind, { x: 0, z: -1 })).toBe(false);
  });

  test("miss each other when apart or on another level", () => {
    expect(collideBodies(body({}), loose(1000), body({ x: 5 }), loose(1000))).toBeUndefined();
    expect(collideBodies(body({}), loose(1000), body({ y: 6 }), loose(1000))).toBeUndefined();
  });
});
