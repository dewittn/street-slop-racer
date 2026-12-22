import type { Point } from "../geo/projection";
import { SpatialGrid } from "../geo/spatial-grid";
import { deckHeightAt, type Deck } from "./bridges";
import type { PlacedBuilding, Wall } from "./city";
import type { Ground } from "./ground";
import { junctionRadius, type RoadNetwork } from "./road-network";

const CELL_M = 12;
const RAIL_STEP_M = 6;
const RAIL_HEIGHT_M = 1.3;
const RAIL_TRIM_M = 2;
const RAIL_NEEDED_ABOVE_M = 0.8;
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

export function buildWalls(buildings: readonly PlacedBuilding[], ground: Ground, network: RoadNetwork): SpatialGrid<Wall> {
  const grid = new SpatialGrid<Wall>(CELL_M);
  for (const building of buildings) {
    if (canDriveUnder(building)) continue;
    for (const ring of [building.ring, ...building.holes]) {
      forEachSide(ring, (a, b) => insertWall(grid, { a, b, minY: building.baseY, maxY: building.topY, kind: "building" }));
    }
  }
  for (const wall of edgeWalls(network.half - EDGE_INSET_M)) insertWall(grid, wall);
  for (const deck of ground.decks) {
    for (const wall of railsFor(deck, ground, network)) insertWall(grid, wall);
  }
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

export function railsFor(deck: Deck, ground: Ground, network: RoadNetwork): Wall[] {
  const { edge, line } = deck;
  const start = Math.max(RAIL_TRIM_M, junctionRadius(network, edge.from));
  const end = line.length - Math.max(RAIL_TRIM_M, junctionRadius(network, edge.to));
  const walls: Wall[] = [];
  for (let s = start; s + 1 < end; s += RAIL_STEP_M) {
    const next = Math.min(end, s + RAIL_STEP_M);
    const height = deckHeightAt(deck, s);
    const middle = line.at((s + next) / 2);
    if (height - ground.terrain.at(middle.x, middle.z) < RAIL_NEEDED_ABOVE_M) continue;
    for (const side of [-edge.halfWidth, edge.halfWidth]) {
      const limits = { minY: height - 1, maxY: height + RAIL_HEIGHT_M };
      walls.push({ a: line.offsetAt(s, side), b: line.offsetAt(next, side), ...limits, kind: "rail" });
    }
  }
  return walls;
}

function forEachSide(ring: readonly Point[], visit: (a: Point, b: Point) => void): void {
  ring.forEach((a, i) => visit(a, ring[(i + 1) % ring.length]));
}
