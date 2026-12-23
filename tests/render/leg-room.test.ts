import { expect, test } from "bun:test";
import look from "../../config/race-look.json";
import { SpatialGrid } from "../../src/geo/spatial-grid";
import { legSpread } from "../../src/render/race/course/leg-room";
import type { Wall } from "../../src/world/city";
import { insertWall } from "../../src/world/walls";

const { kerbGap, thickness, leastShare } = look.gantry;
const NORTHBOUND = { x: 0, z: 0, dirX: 0, dirZ: -1, halfWidth: 6 };

function wallsAt(...distances: number[]): SpatialGrid<Wall> {
  const walls = new SpatialGrid<Wall>(12);
  for (const x of distances) insertWall(walls, { a: { x, z: -20 }, b: { x, z: 20 }, minY: 0, maxY: 9, kind: "building" });
  return walls;
}

test("the legs stand just off the road when there is room", () => {
  expect(legSpread(NORTHBOUND, wallsAt())).toBe(6 + kerbGap);
  expect(legSpread(NORTHBOUND, wallsAt(-9, 9))).toBe(6 + kerbGap);
});

test("a building on either side pulls them in until they clear it", () => {
  for (const x of [6.2, -6.2]) expect(legSpread(NORTHBOUND, wallsAt(x)) + thickness / 2).toBeCloseTo(6.2, 5);
});

test("they never close off the road", () => {
  expect(legSpread(NORTHBOUND, wallsAt(2))).toBe(6 * leastShare);
});
