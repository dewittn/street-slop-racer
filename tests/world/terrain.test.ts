import { describe, expect, test } from "bun:test";
import { isInsidePolygon } from "../../src/geo/polygon";
import { Polyline } from "../../src/geo/polyline";
import { buildRoadNetwork } from "../../src/world/road-network";
import { Terrain } from "../../src/world/terrain";
import { AREA, crossroads, flatTerrain, way } from "../flat-world";

describe("Terrain", () => {
  test("measures height from the centre of the square", () => {
    const terrain = flatTerrain((x) => x * 0.1);
    expect(terrain.at(0, 0)).toBeCloseTo(0, 3);
    expect(terrain.at(203, 51)).toBeCloseTo(20.3, 2);
    expect(terrain.seaLevel).toBeCloseTo(-100, 3);
  });

  test("levels streets across a slope but leaves far ground alone", () => {
    const terrain = flatTerrain((x) => x * 0.3);
    terrain.flattenRoads(buildRoadNetwork(crossroads(), AREA));
    expect(Math.abs(terrain.at(4, 150) - terrain.at(-4, 150))).toBeLessThan(0.3);
    expect(terrain.at(60, 150)).toBeCloseTo(18, 1);
  });

  test("keeps streets by the sea above the waterline", () => {
    const harbour = (x: number) => (x > 100 ? -100.4 : 0);
    const dry = flatTerrain(harbour);
    dry.flattenRoads(buildRoadNetwork(crossroads(), AREA), true);
    expect(dry.at(250, 0)).toBeGreaterThan(dry.seaLevel + 0.5);
    expect(dry.at(250, 60)).toBeLessThan(dry.seaLevel);
  });

  test("cuts away ground that would poke through a bridge", () => {
    const terrain = flatTerrain((x) => (Math.abs(x - 60) < 20 ? 9 : 0));
    terrain.cutBelow(new Polyline([{ x: -100, z: 0 }, { x: 100, z: 0 }]), () => 5, () => 6);
    expect(terrain.at(60, 0)).toBeLessThan(6);
    expect(terrain.at(-60, 0)).toBeCloseTo(0, 3);
    expect(terrain.at(60, 60)).toBeCloseTo(9, 0);
  });

  test("leaves the ground under a street alone when a deep cutting runs beside it", () => {
    const terrain = flatTerrain();
    const line = new Polyline([{ x: -100, z: 0 }, { x: 100, z: 0 }]);
    const [street] = buildRoadNetwork({ elements: [way(1, { highway: "residential" }, [{ x: -100, z: 14, node: 1 }, { x: 100, z: 14, node: 2 }])] }, AREA).edges;
    terrain.cutBelow(line, () => 5, () => -5, terrain.metresToKerb([street]));
    for (const z of [14 - street.halfWidth, 14, 14 + street.halfWidth]) expect(terrain.at(0, z)).toBeGreaterThan(-0.15);
    expect(terrain.at(0, 0)).toBeLessThan(-4.9);
  });

  test("doesn't bulge above the edge of a drop", () => {
    const terrain = flatTerrain();
    terrain.heights.forEach((_, i) => (terrain.heights[i] = i % terrain.shape.cells < 200 ? 0 : -8));
    for (let x = -30; x <= 30; x += 0.5) expect(terrain.at(x, 0)).toBeLessThan(0.11);
  });

  test("sinks water below its banks", () => {
    const terrain = flatTerrain();
    const pond = { kind: "water" as const, holes: [], ring: [{ x: 100, z: 100 }, { x: 200, z: 100 }, { x: 200, z: 200 }, { x: 100, z: 200 }] };
    expect(terrain.sinkWater([pond]).get(pond)).toBeCloseTo(0, 3);
    expect(terrain.at(150, 150)).toBeLessThan(-1);
  });

  test("finds the ground inside a bent lake but not on its island", () => {
    const terrain = flatTerrain();
    const at = (points: [number, number][]) => points.map(([x, z]) => ({ x, z }));
    const lake = {
      kind: "water" as const,
      ring: at([[-150, -120], [160, -90], [40, 10], [170, 140], [-30, 60], [-140, 150]]),
      holes: [at([[-60, -60], [-20, -70], [-10, -20], [-55, -15]])],
    };
    const { cells, cellSize, half } = terrain.shape;
    const expected: number[] = [];
    for (let index = 0; index < cells * cells; index++) {
      const point = { x: (index % cells) * cellSize - half, z: Math.floor(index / cells) * cellSize - half };
      if (isInsidePolygon(point, lake)) expected.push(index);
    }
    const found: number[] = [];
    terrain.forEachVertexInside(lake, (index) => found.push(index));
    expect(found.length).toBeGreaterThan(100);
    expect(found).toEqual(expected);
  });

  test("keeps the detail of well-known land, but not under a street", () => {
    const { shape, heights } = flatTerrain();
    const terrain = new Terrain({ shape, elevations: heights.map((_, i) => (i % 2 === 0 ? 1 : 0)), base: 0, isFine: true });
    expect(terrain.at(100, 100) - terrain.at(105, 100)).toBeCloseTo(1, 3);
    expect(terrain.roadLevelAt(100, 100)).toBeCloseTo(0.5, 1);
    expect(terrain.roadLevelAt(105, 100)).toBeCloseTo(0.5, 1);
  });

  test("doesn't let a quay wall or a cliff pull on the street beside it", () => {
    const { shape, heights } = flatTerrain();
    const quay = heights.map((_, i) => ((i % shape.cells) * shape.cellSize - shape.half > 108 ? -9 : 0));
    expect(new Terrain({ shape, elevations: quay, base: 0, isFine: true }).roadLevelAt(100, 40)).toBeCloseTo(0, 5);
  });

  test("gives a street the slope of the land under it", () => {
    const { shape, heights } = flatTerrain((x) => x * 0.2);
    const terrain = new Terrain({ shape, elevations: heights, base: 0, isFine: true });
    for (const x of [-203, 11.7, 148]) expect(terrain.roadLevelAt(x, 40)).toBeCloseTo(x * 0.2, 1);
  });

  test("refuses a grid that doesn't match its header", () => {
    expect(() => new Terrain({ shape: { cells: 3, cellSize: 5, half: 5 }, elevations: new Float32Array(4), base: 0, isFine: true })).toThrow("does not match");
  });
});
