import tuning from "../../config/rush.json";
import { distance } from "../geo/polyline";
import type { Point } from "../geo/projection";
import { junctionRadius, type RoadEdge, type RoadNetwork } from "../world/road-network";
import { shortenStreet } from "../world/shorten-street";
import type { Corner } from "./types";

export type StreetCorner = Point & Corner & { nodeId: number; rank: number; isCrossroads: boolean };

type Crossing = { nodeId: number; at: Point; streets: Corner["streets"]; rank: number; isCrossroads: boolean };

const { skippedKinds, leastArms, edgeMarginM, sameCornerM, reachMarginM } = tuning.corners;

export function findCorners(network: RoadNetwork, closedEdges: ReadonlySet<number>): StreetCorner[] {
  const crossings = new Map<string, Crossing[]>();
  for (const { id, x, z } of network.nodes) {
    if (Math.max(Math.abs(x), Math.abs(z)) > network.half - edgeMarginM) continue;
    const crossing = crossingAt(network, id, closedEdges);
    if (!crossing) continue;
    const key = [...crossing.streets].sort().join("|");
    crossings.set(key, [...(crossings.get(key) ?? []), crossing]);
  }
  return [...crossings.values()].flatMap(groupNearby).map((group) => cornerOf(network, group));
}

function crossingAt(network: RoadNetwork, nodeId: number, closedEdges: ReadonlySet<number>): Crossing | undefined {
  const { x, z, edges } = network.nodes[nodeId];
  const arms = edges.map((id) => network.edges[id]).filter((edge) => !closedEdges.has(edge.id) && isStreet(edge));
  if (arms.length < leastArms || arms.some(({ isBridge }) => isBridge)) return undefined;
  const ranks = new Map<string, number>();
  for (const { name, rank } of arms) ranks.set(name, Math.max(rank, ranks.get(name) ?? 0));
  const [first, second] = [...ranks].sort((a, b) => b[1] - a[1]);
  if (!second || shortenStreet(first[0]) === shortenStreet(second[0])) return undefined;
  return { nodeId, at: { x, z }, streets: [first[0], second[0]], rank: second[1], isCrossroads: arms.length > leastArms };
}

function isStreet({ name, kind }: RoadEdge): boolean {
  return name !== "" && !skippedKinds.includes(kind);
}

function groupNearby(crossings: readonly Crossing[]): Crossing[][] {
  const groups: Crossing[][] = [];
  for (const crossing of crossings) {
    const known = groups.find((group) => group.some(({ at }) => distance(at, crossing.at) < sameCornerM));
    if (known) known.push(crossing);
    else groups.push([crossing]);
  }
  return groups;
}

function cornerOf(network: RoadNetwork, group: readonly Crossing[]): StreetCorner {
  const total = group.reduce((sum, { at }) => ({ x: sum.x + at.x, z: sum.z + at.z }), { x: 0, z: 0 });
  const middle = { x: total.x / group.length, z: total.z / group.length };
  const nearest = group.reduce((a, b) => (distance(b.at, middle) < distance(a.at, middle) ? b : a));
  const reaches = group.map(({ nodeId, at }) => distance(at, middle) + junctionRadius(network, nodeId));
  const { nodeId, streets, rank } = nearest;
  const isCrossroads = group.some((crossing) => crossing.isCrossroads);
  return { ...middle, nodeId, streets, rank, isCrossroads, reachM: Math.max(...reaches) + reachMarginM };
}
