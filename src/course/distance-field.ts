import { MinQueue } from "../geo/min-queue";
import type { RoadNetwork } from "../world/road-network";

export type RoadSpot = { edgeId: number; s: number };

export class DistanceField {
  readonly #network: RoadNetwork;
  readonly #target: RoadSpot;
  readonly #fromNode: Float64Array;

  constructor(network: RoadNetwork, target: RoadSpot, closedEdges: ReadonlySet<number>, reachM = Infinity) {
    this.#network = network;
    this.#target = target;
    this.#fromNode = new Float64Array(network.nodes.length).fill(Infinity);
    this.#spread(closedEdges, reachM);
  }

  from({ edgeId, s }: RoadSpot): number {
    const { from, to, line } = this.#network.edges[edgeId];
    const direct = edgeId === this.#target.edgeId ? Math.abs(s - this.#target.s) : Infinity;
    return Math.min(direct, s + this.#fromNode[from], line.length - s + this.#fromNode[to]);
  }

  #spread(closedEdges: ReadonlySet<number>, reachM: number): void {
    const { nodes, edges } = this.#network;
    const { edgeId, s } = this.#target;
    const last = edges[edgeId];
    const queue = new MinQueue<{ nodeId: number; cost: number }>();
    queue.push({ nodeId: last.from, cost: s });
    queue.push({ nodeId: last.to, cost: last.line.length - s });
    for (let next = queue.pop(); next && next.cost <= reachM; next = queue.pop()) {
      if (next.cost >= this.#fromNode[next.nodeId]) continue;
      this.#fromNode[next.nodeId] = next.cost;
      for (const id of nodes[next.nodeId].edges) {
        if (closedEdges.has(id)) continue;
        const { from, to, line } = edges[id];
        queue.push({ nodeId: from === next.nodeId ? to : from, cost: next.cost + line.length });
      }
    }
  }
}
