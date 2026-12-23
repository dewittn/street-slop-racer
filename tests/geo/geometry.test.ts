import { describe, expect, test } from "bun:test";
import { boundsOf, Projection, toTilePosition } from "../../src/geo/projection";
import { joinRings, isInsidePolygon, signedArea } from "../../src/geo/polygon";
import { Polyline, roundCorners, segmentsCross } from "../../src/geo/polyline";
import { SpatialGrid } from "../../src/geo/spatial-grid";

const SQUARE = [
  { x: 0, z: 0 },
  { x: 10, z: 0 },
  { x: 10, z: 10 },
  { x: 0, z: 10 },
];

test("a grid visits an item once per cell when it is put there twice in a row", () => {
  const grid = new SpatialGrid<string>(10);
  const box = { minX: 1, maxX: 2, minZ: 1, maxZ: 2 };
  for (const item of ["road", "road", "river"]) grid.insert(item, box);
  const seen: string[] = [];
  grid.forEachNear(1, 1, 0, (item) => seen.push(item));
  expect(seen).toEqual(["road", "river"]);
});

describe("Projection", () => {
  test("puts north at negative z and east at positive x, and reverses cleanly", () => {
    const projection = new Projection({ lat: 37.8, lon: -122.4 });
    const point = projection.toLocal({ lat: 37.81, lon: -122.39 });
    expect(point.z).toBeCloseTo(-1113.2, 0);
    expect(point.x).toBeGreaterThan(800);
    const back = projection.toLatLon(point);
    expect(back.lat).toBeCloseTo(37.81, 8);
    expect(back.lon).toBeCloseTo(-122.39, 8);
  });

  test("bounds surround the centre", () => {
    const bounds = boundsOf({ lat: 37.8, lon: -122.4, size: 1000 });
    expect(bounds.north).toBeGreaterThan(37.8);
    expect(bounds.south).toBeLessThan(37.8);
    expect(bounds.east).toBeGreaterThan(bounds.west);
  });

  test("the equator and prime meridian meet at the middle tile corner", () => {
    const { x, y } = toTilePosition({ lat: 0, lon: 0 }, 1);
    expect(x).toBeCloseTo(1, 9);
    expect(y).toBeCloseTo(1, 9);
  });
});

describe("Polyline", () => {
  const line = new Polyline([{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 20 }]);

  test("turns gradually around a corner when asked for a smooth direction", () => {
    const { x, z, dirX, dirZ } = line.smoothAt(10, 4);
    expect([x, z]).toEqual([10, 0]);
    expect(dirX).toBeCloseTo(Math.SQRT1_2);
    expect(dirZ).toBeCloseTo(Math.SQRT1_2);
    expect(line.smoothAt(20, 4).dirZ).toBeCloseTo(1);
  });

  test("measures length and finds positions along itself", () => {
    expect(line.length).toBe(30);
    expect(line.at(15)).toMatchObject({ x: 10, z: 5, dirX: 0, dirZ: 1 });
  });

  test("offsets to the right of travel", () => {
    expect(line.offsetAt(5, 2)).toMatchObject({ x: 5, z: 2 });
  });

  test("finds the nearest point and which side it is on", () => {
    const right = line.nearest({ x: 4, z: 3 });
    expect(right.s).toBe(4);
    expect(right.side).toBe(3);
    expect(line.nearest({ x: 4, z: -3 }).side).toBe(-3);
  });

  test("keeps to the requested window", () => {
    expect(line.nearest({ x: 0, z: 0 }, 12, 30).s).toBeGreaterThanOrEqual(10);
  });

  test("slices between two positions", () => {
    expect(line.slice(5, 15)).toEqual([{ x: 5, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 5 }]);
  });

  test("refuses a line with no length", () => {
    expect(() => new Polyline([{ x: 1, z: 1 }, { x: 1, z: 1 }])).toThrow("two distinct points");
  });
});

describe("polygons", () => {
  test("holes are outside", () => {
    const polygon = { ring: SQUARE, holes: [[{ x: 4, z: 4 }, { x: 6, z: 4 }, { x: 6, z: 6 }, { x: 4, z: 6 }]] };
    expect(isInsidePolygon({ x: 2, z: 2 }, polygon)).toBe(true);
    expect(isInsidePolygon({ x: 5, z: 5 }, polygon)).toBe(false);
    expect(isInsidePolygon({ x: 12, z: 5 }, polygon)).toBe(false);
  });

  test("joins ring pieces drawn in either direction", () => {
    const rings = joinRings([[SQUARE[0], SQUARE[1], SQUARE[2]], [SQUARE[0], SQUARE[3], SQUARE[2]]]);
    expect(rings).toHaveLength(1);
    expect(Math.abs(signedArea(rings[0]))).toBe(100);
  });

  test("drops a ring that never closes", () => {
    expect(joinRings([[SQUARE[0], SQUARE[1], SQUARE[2]]])).toHaveLength(0);
  });
});

test("rounding corners keeps both ends", () => {
  const rounded = roundCorners([{ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 10, z: 10 }]);
  expect(rounded[0]).toEqual({ x: 0, z: 0 });
  expect(rounded[rounded.length - 1]).toEqual({ x: 10, z: 10 });
  expect(rounded.some(({ x, z }) => x === 10 && z === 0)).toBe(false);
});

test("rounding a long bend stays close to the real corner", () => {
  const rounded = new Polyline(roundCorners([{ x: 0, z: 0 }, { x: 300, z: 0 }, { x: 300, z: 300 }]));
  expect(rounded.nearest({ x: 300, z: 0 }).distance).toBeLessThan(5);
});

test("segments report where they cross", () => {
  expect(segmentsCross({ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 5, z: -5 }, { x: 5, z: 5 })).toBe(0.5);
  expect(segmentsCross({ x: 0, z: 0 }, { x: 10, z: 0 }, { x: 0, z: 1 }, { x: 10, z: 1 })).toBeUndefined();
});
