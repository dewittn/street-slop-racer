import { describe, expect, test } from "bun:test";
import { SpatialGrid } from "../../src/geo/spatial-grid";
import { collideBodies, collideWithWalls, type Body } from "../../src/sim/collision";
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
  test("share momentum, and the heavier car keeps more speed", () => {
    const heavy = body({ z: 4, vz: -20 });
    const light = body({ z: 0 });
    const impact = collideBodies(heavy, 2400, light, 1200);
    expect(impact?.speed).toBe(20);
    expect(heavy.vz * 2400 + light.vz * 1200).toBeCloseTo(-20 * 2400, 4);
    expect(light.vz).toBeLessThan(heavy.vz);
  });

  test("miss each other when apart or on another level", () => {
    expect(collideBodies(body({}), 1000, body({ x: 5 }), 1000)).toBeUndefined();
    expect(collideBodies(body({}), 1000, body({ y: 6 }), 1000)).toBeUndefined();
  });
});
