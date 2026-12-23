import settings from "../../config/bridges.json";
import { isOver, profileOf } from "./deck-graph";
import type { RoadEdge, RoadNetwork } from "./road-network";
import type { SurfaceContacts } from "./surface-contacts";
import type { Terrain } from "./terrain";

type Reach = { nodeId: number; metres: number };

const { wantedM } = settings.clearance;
const LONGEST_M = 700;

export function roadsNearBridges(network: RoadNetwork): RoadEdge[] {
  const ends = network.edges.filter(({ isBridge }) => isBridge).flatMap(({ from, to }) => [from, to]);
  const near = spread(network, ends.map((nodeId) => ({ nodeId, metres: LONGEST_M })));
  return network.edges.filter((edge) => edge.isBridge || edge.isHighway || near.has(edge.id));
}

export function rampUpToBridges(network: RoadNetwork, contacts: SurfaceContacts, terrain: Terrain): RoadNetwork {
  const starts: Reach[] = [];
  for (const { edge, step, contacts: around } of contacts.all) {
    if (!edge.isBridge) continue;
    around.forEach((touching, i) => {
      for (const contact of touching) {
        if (!isOver(edge, contact)) continue;
        const { edge: other, s } = contact;
        const below = other.line.at(s);
        const top = terrain.at(below.x, below.z) + wantedM * (other.isBridge ? 2 : 1);
        for (const [nodeId, gone] of [[edge.from, i * step], [edge.to, edge.line.length - i * step]]) {
          const node = network.nodes[nodeId];
          starts.push({ nodeId, metres: approachLength(top - terrain.at(node.x, node.z), edge) - gone });
        }
      }
    });
  }
  const ramps = spread(network, starts);
  const edges = network.edges.map((edge) => (ramps.has(edge.id) ? { ...edge, isBridge: true, isRamp: true } : edge));
  return { ...network, edges };
}

function approachLength(rise: number, edge: RoadEdge): number {
  const { crestRadiusM, sagRadiusM } = profileOf(edge);
  return Math.min(LONGEST_M, Math.sqrt(2 * Math.max(0, rise) * (crestRadiusM + sagRadiusM)));
}

function spread(network: RoadNetwork, starts: readonly Reach[]): Set<number> {
  const { nodes, edges } = network;
  const ramps = new Set<number>();
  const left = new Map<number, number>();
  const queue: Reach[] = [];
  const reach = (nodeId: number, metres: number) => {
    if (metres <= (left.get(nodeId) ?? 0)) return;
    left.set(nodeId, metres);
    queue.push({ nodeId, metres });
  };
  for (const { nodeId, metres } of starts) reach(nodeId, metres);
  for (let at = queue.pop(); at; at = queue.pop()) {
    const { nodeId, metres } = at;
    if (metres < (left.get(nodeId) ?? 0) || !canClimbThrough(network, nodeId)) continue;
    for (const id of nodes[nodeId].edges) {
      const { from, to, line, isBridge } = edges[id];
      if (!isBridge) ramps.add(id);
      reach(from === nodeId ? to : from, metres - line.length);
    }
  }
  return ramps;
}

function canClimbThrough({ nodes, edges }: RoadNetwork, nodeId: number): boolean {
  const arms = nodes[nodeId].edges;
  if (arms.length <= 2) return arms.length === 2;
  const streets = arms.filter((id) => !edges[id].isHighway && !edges[id].isBridge);
  return streets.length === 0 || (streets.length === 1 && arms.some((id) => edges[id].isBridge));
}
