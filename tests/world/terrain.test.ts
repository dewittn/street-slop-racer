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
    terrain.cutBelow(new Polyline([{ x: -100, z: 0 }, { x: 100, z: 0 }]), 5, () => 6);
    expect(terrain.at(60, 0)).toBeLessThan(6);
    expect(terrain.at(-60, 0)).toBeCloseTo(0, 3);
    expect(terrain.at(60, 60)).toBeCloseTo(9, 0);
  });

  test("leaves the ground under a street alone when a deep cutting runs beside it", () => {
    const terrain = flatTerrain();
    const line = new Polyline([{ x: -100, z: 0 }, { x: 100, z: 0 }]);
    const [street] = buildRoadNetwork({ elements: [way(1, { highway: "residential" }, [{ x: -100, z: 14, node: 1 }, { x: 100, z: 14, node: 2 }])] }, AREA).edges;
    terrain.cutBelow(line, 5, () => -5, terrain.metresToKerb([street]));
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

  test("refuses a grid that doesn't match its header", () => {
    expect(() => new Terrain({ cells: 3, cellSize: 5, half: 5 }, new Float32Array(4))).toThrow("does not match");
  });
});
