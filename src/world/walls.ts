import type { Point } from "../geo/projection";
import { SpatialGrid } from "../geo/spatial-grid";
import type { Barriers } from "./barriers";
import type { PlacedBuilding, Wall } from "./city";

const CELL_M = 12;
const EDGE_INSET_M = 1;
const DRIVE_UNDER_M = 4;

export function insertWall(grid: SpatialGrid<Wall>, wall: Wall): void {
  const { a, b } = wall;
  grid.insert(wall, {
    minX: Math.min(a.x, b.x),
    maxX: Math.max(a.x, b.x),
    minZ: Math.min(a.z, b.z),
    maxZ: Math.max(a.z, b.z),
  });
}

export function buildWalls(buildings: readonly PlacedBuilding[], barriers: Barriers, half: number): SpatialGrid<Wall> {
  const grid = new SpatialGrid<Wall>(CELL_M);
  for (const building of buildings) {
    if (canDriveUnder(building)) continue;
    for (const ring of [building.ring, ...building.holes]) {
      forEachSide(ring, (a, b) => insertWall(grid, { a, b, minY: building.baseY, maxY: building.topY, kind: "building" }));
    }
  }
  for (const wall of edgeWalls(half - EDGE_INSET_M)) insertWall(grid, wall);
  for (const wall of barrierWalls(barriers)) insertWall(grid, wall);
  return grid;
}

export function canDriveUnder({ raisedBy }: PlacedBuilding): boolean {
  return raisedBy >= DRIVE_UNDER_M;
}

function edgeWalls(reach: number): Wall[] {
  const corners = [
    { x: -reach, z: -reach },
    { x: reach, z: -reach },
    { x: reach, z: reach },
    { x: -reach, z: reach },
  ];
  const walls: Wall[] = [];
  forEachSide(corners, (a, b) => walls.push({ a, b, minY: -Infinity, maxY: Infinity, kind: "edge" }));
  return walls;
}

export function barrierWalls({ runs, endWalls }: Barriers): Wall[] {
  const along = runs.flatMap(({ posts }) =>
    posts.slice(1).map((b, i): Wall => {
      const a = posts[i];
      return { a, b, minY: Math.min(a.foot, b.foot), maxY: Math.min(a.top, b.top), kind: "rail" };
    }),
  );
  return [...along, ...endWalls.map(({ a, b, foot, top }): Wall => ({ a, b, minY: foot, maxY: top, kind: "rail" }))];
}

function forEachSide(ring: readonly Point[], visit: (a: Point, b: Point) => void): void {
  ring.forEach((a, i) => visit(a, ring[(i + 1) % ring.length]));
}
