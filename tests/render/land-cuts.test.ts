import { expect, test } from "bun:test";
import { Polyline } from "../../src/geo/polyline";
import { LandCuts, type LandCell, type LandVertex } from "../../src/render/world/land-cuts";
import { MeshBuilder } from "../../src/render/world/mesh-builder";
import { Ground } from "../../src/world/ground";
import { flatCity, flatTerrain, way } from "../flat-world";

const ROAD_Y = -5;
const CELL_M = 5;
const { edges } = flatCity([way(1, { highway: "motorway" }, [{ x: -100, z: 0, node: 1 }, { x: 100, z: 0, node: 2 }])], []).network;
const [{ halfWidth }] = edges;
const line = new Polyline([{ x: -100, z: 0 }, { x: 100, z: 0 }]);
const cuts = new LandCuts(new Ground(flatTerrain(), [{ edge: edges[0], line, heights: [ROAD_Y, ROAD_Y], step: line.length, isSolid: [false, false] }]));

test("land far from a lowered road is left whole", () => {
  const builder = new MeshBuilder();
  expect(cuts.open(builder, cellAt(halfWidth + 10))).toBe(false);
  expect(builder.isEmpty).toBe(true);
});

test("land over a lowered road is opened, with a wall down to the road at its edge", () => {
  const builder = new MeshBuilder();
  expect(cuts.open(builder, cellAt(halfWidth - 2))).toBe(true);
  const triangles = trianglesOf(builder);
  const flat = triangles.filter((corners) => corners.every(({ y }) => y === 0));
  const upright = triangles.filter((corners) => corners.some(({ y }) => y < ROAD_Y));
  expect(flat.length).toBeGreaterThan(0);
  expect(upright.length).toBeGreaterThan(0);
  expect(Math.min(...flat.flat().map(({ z }) => z))).toBeGreaterThan(halfWidth - 0.7);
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
