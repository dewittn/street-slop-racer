import settings from "../../config/bridges.json";
import { MinQueue } from "../geo/min-queue";
import type { RoadEdge, RoadNetwork } from "./road-network";

const { openShare, fullShare, leastRise, fullAboveM } = settings.ramps;

export class RampWalls {
  readonly #toStreet: Float64Array;
  readonly #toHighway: Float64Array;

  constructor(network: RoadNetwork) {
    const touches = (wanted: (edge: RoadEdge) => boolean) =>
      network.nodes.filter(({ edges }) => edges.some((id) => wanted(network.edges[id]))).map(({ id }) => id);
    this.#toStreet = alongRamps(network, touches(({ isHighway }) => !isHighway));
    this.#toHighway = alongRamps(network, touches((edge) => edge.isHighway && !isRamp(edge)));
  }

  riseAt(edge: RoadEdge, s: number): number {
    if (!edge.isHighway) return 0;
    if (!isRamp(edge)) return 1;
    const toStreet = nearest(this.#toStreet, edge, s);
    if (toStreet === Infinity) return 1;
    const toHighway = nearest(this.#toHighway, edge, s);
    const share = toHighway === Infinity ? 0 : toStreet / Math.max(1, toStreet + toHighway);
    if (share <= openShare) return 0;
    return leastRise + (1 - leastRise) * Math.min(1, (share - openShare) / (fullShare - openShare));
  }
}

export function railRise({ isHighway }: RoadEdge, lift: number): number {
  return isHighway ? Math.max(leastRise, Math.min(1, lift / fullAboveM)) : 1;
}

function isRamp({ kind }: RoadEdge): boolean {
  return kind.endsWith("_link");
}

function nearest(fromNode: Float64Array, { from, to, line }: RoadEdge, s: number): number {
  return Math.min(fromNode[from] + s, fromNode[to] + line.length - s);
}

function alongRamps({ nodes, edges }: RoadNetwork, sources: readonly number[]): Float64Array {
  const metres = new Float64Array(nodes.length).fill(Infinity);
  const queue = new MinQueue<{ nodeId: number; cost: number }>();
  for (const nodeId of sources) queue.push({ nodeId, cost: 0 });
  for (let next = queue.pop(); next; next = queue.pop()) {
    if (next.cost >= metres[next.nodeId]) continue;
    metres[next.nodeId] = next.cost;
    for (const id of nodes[next.nodeId].edges) {
      const edge = edges[id];
      if (edge.isHighway && isRamp(edge)) queue.push({ nodeId: edge.from === next.nodeId ? edge.to : edge.from, cost: next.cost + edge.line.length });
    }
  }
  return metres;
}
