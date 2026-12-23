import { expect, test } from "bun:test";
import { Polyline } from "../../src/geo/polyline";
import { LandCuts, type LandCell, type LandVertex } from "../../src/render/world/land-cuts";
import { look } from "../../src/render/world/look";
import { MeshBuilder } from "../../src/render/world/mesh-builder";
import { Ground } from "../../src/world/ground";
import { flatCity, flatTerrain, way } from "../flat-world";

const ROAD_Y = -5;
const CELL_M = 5;
const { edges } = flatCity([way(1, { highway: "motorway" }, [{ x: -100, z: 0, node: 1 }, { x: 100, z: 0, node: 2 }])], []).network;
const [{ halfWidth }] = edges;
const edgeZ = halfWidth + look.terrain.cutEdgeM;
const line = new Polyline([{ x: -100, z: 0 }, { x: 100, z: 0 }]);
const cuts = new LandCuts(new Ground(flatTerrain(), [{ edge: edges[0], line, heights: [ROAD_Y, ROAD_Y], step: line.length, isSolid: [false, false] }]));

test("land far from a lowered road is left whole", () => {
  const builders = { land: new MeshBuilder(), walls: new MeshBuilder() };
  expect(cuts.open(builders, cellAt(halfWidth + 10))).toBe(false);
  expect(builders.land.isEmpty && builders.walls.isEmpty).toBe(true);
});

test("land over a lowered road is opened, with a wall down to the road at its edge", () => {
  const builders = { land: new MeshBuilder(), walls: new MeshBuilder() };
  expect(cuts.open(builders, cellAt(halfWidth - 2))).toBe(true);
  const land = trianglesOf(builders.land);
  const kept = land.filter((corners) => corners.every(({ y }) => y === 0)).flat();
  const floor = land.filter((corners) => corners.every(({ y }) => y < ROAD_Y)).flat();
  const wall = trianglesOf(builders.walls).flat();
  expect(kept.length + floor.length).toBe(land.flat().length);
  expect(Math.min(...kept.map(({ z }) => z))).toBeCloseTo(edgeZ, 4);
  expect(Math.max(...floor.map(({ z }) => z))).toBeCloseTo(edgeZ, 4);
  for (const { z } of wall) expect(z).toBeCloseTo(edgeZ, 4);
  expect(Math.max(...wall.map(({ y }) => y))).toBe(0);
  expect(Math.min(...wall.map(({ y }) => y))).toBeLessThan(ROAD_Y);
});

function cellAt(z: number): LandCell {
  const corner = (across: number, down: number): LandVertex => ({
    x: across * CELL_M,
    y: 0,
    z: z + down * CELL_M,
    normal: [0, 1, 0],
    share: [1, 0, 0, 0],
    tone: [1, 1, 1],
  });
  return [corner(0, 0), corner(1, 0), corner(0, 1), corner(1, 1)];
}

function trianglesOf(builder: MeshBuilder): { y: number; z: number }[][] {
  const geometry = builder.toGeometry();
  const { position } = geometry.attributes;
  const corners = Array.from(geometry.index?.array ?? [], (index) => ({ y: position.getY(index), z: position.getZ(index) }));
  return Array.from({ length: corners.length / 3 }, (_, i) => corners.slice(i * 3, i * 3 + 3));
}
