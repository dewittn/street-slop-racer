import { SpatialGrid } from "../geo/spatial-grid";
import type { City, Wall } from "../world/city";
import { junctionRadius } from "../world/road-network";
import { insertWall } from "../world/walls";

const CELL_M = 12;
const BESIDE_JUNCTION_M = 2;
const SIDE_REACH_M = 3;
const BARRIER_HEIGHT_M = 1.6;

export function closureWalls(city: City, closedEdges: ReadonlySet<number>): SpatialGrid<Wall> {
  const grid = new SpatialGrid<Wall>(CELL_M);
  for (const id of closedEdges) {
    for (const wall of barriersFor(city, id)) insertWall(grid, wall);
  }
  return grid;
}

function barriersFor(city: City, edgeId: number): Wall[] {
  const { network, ground } = city;
  const edge = network.edges[edgeId];
  const reach = edge.halfWidth + SIDE_REACH_M;
  const middle = edge.line.length / 2;
  const ends = [
    Math.min(middle, junctionRadius(network, edge.from) + BESIDE_JUNCTION_M),
    Math.max(middle, edge.line.length - junctionRadius(network, edge.to) - BESIDE_JUNCTION_M),
  ];
  return ends.map((s) => {
    const { x, z } = edge.line.at(s);
    const y = ground.heightAt(x, z, Infinity);
    const limits = { minY: y - 1, maxY: y + BARRIER_HEIGHT_M };
    return { a: edge.line.offsetAt(s, -reach), b: edge.line.offsetAt(s, reach), ...limits, kind: "closure" };
  });
}
