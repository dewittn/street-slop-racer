import tuning from "../../config/rush.json";
import { distance } from "../geo/polyline";
import type { Point } from "../geo/projection";
import type { RoadNetwork } from "../world/road-network";
import type { Span } from "./path-search";

export type Way = { facing: number; trend: number };

const { flow } = tuning;
const SAMPLE_M = 10;
const SAMPLES_BACK = 4;

export function bearingTo(from: Point, to: Point): number {
  return Math.atan2(to.x - from.x, from.z - to.z);
}

export function angleBetween(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

export function bendTowards(from: Point, to: Point, { facing, trend }: Way): number {
  const bearing = bearingTo(from, to);
  return Math.max(angleBetween(bearing, facing), angleBetween(bearing, trend) * flow.trendShare);
}

export function bendCost(bend: number): number {
  return Math.max(0, bend - flow.gentleRad) * flow.costs.bend + (bend > flow.behindRad ? flow.costs.behind : 0);
}

export function deadEndCost(corner: Point, trend: number, others: readonly Point[], wanted: number): number {
  let least = Math.PI;
  for (const other of others) {
    const share = distance(corner, other) / wanted;
    if (share < flow.onward.nearest || share > flow.onward.farthest) continue;
    least = Math.min(least, angleBetween(bearingTo(corner, other), trend));
    if (least < flow.gentleRad) return 0;
  }
  return (least - flow.gentleRad) * flow.costs.deadEnd;
}

export function straightRun(network: RoadNetwork, spans: readonly Span[], facing: number): number {
  const headings = Array<number>(SAMPLES_BACK).fill(facing);
  let metres = 0;
  for (const span of spans) {
    const { line } = network.edges[span.edgeId];
    const length = Math.abs(span.toS - span.fromS);
    for (let along = Math.min(SAMPLE_M, length) / 2; along < length; along += SAMPLE_M) {
      const heading = headingAt(line.at(span.fromS + along * span.heading), span);
      if (angleBetween(heading, headings[headings.length - SAMPLES_BACK]) > flow.turnRad) return metres + along;
      headings.push(heading);
    }
    metres += length;
  }
  return metres;
}

export function goesStraightOn(network: RoadNetwork, last: Span, closedEdges: ReadonlySet<number>): boolean {
  const { from, to, line } = network.edges[last.edgeId];
  const facing = headingAt(line.at(last.toS), last);
  const node = network.nodes[last.heading === 1 ? to : from];
  return node.edges.some((id) => {
    if (id === last.edgeId || closedEdges.has(id)) return false;
    const edge = network.edges[id];
    const leaves = edge.from === node.id;
    const reach = Math.min(SAMPLE_M, edge.line.length);
    return angleBetween(headingAt(edge.line.at(leaves ? reach : edge.line.length - reach), { heading: leaves ? 1 : -1 }), facing) < flow.turnRad;
  });
}

function headingAt({ dirX, dirZ }: { dirX: number; dirZ: number }, { heading }: Pick<Span, "heading">): number {
  return Math.atan2(dirX * heading, -dirZ * heading);
}
