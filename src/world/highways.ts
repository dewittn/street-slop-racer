import settings from "../../config/bridges.json";
import { boxOf } from "../geo/polygon";
import type { Point } from "../geo/projection";
import type { RoadClass, RoadEdge, RoadNetwork } from "./road-network";

const { leastRunM, signalReachM } = settings.openHighway;
const ARM_M = 15;
const MERGE_COSINE = 0.7;
const TRUNKS: ReadonlySet<RoadClass> = new Set(["trunk", "trunk_link"]);

export function markHighways(network: RoadNetwork): RoadNetwork {
  const open = new TrunkRoads(network).findOpen();
  const edges = network.edges.map((edge) => (open.has(edge.id) ? { ...edge, isHighway: true } : edge));
  return { ...network, edges };
}

class TrunkRoads {
  readonly #network: RoadNetwork;
  readonly #free: ReadonlySet<number>;

  constructor(network: RoadNetwork) {
    this.#network = network;
    const trunks = network.edges.filter(({ kind }) => TRUNKS.has(kind));
    this.#free = new Set(trunks.filter((edge) => !this.#stopsHalfway(edge)).map(({ id }) => id));
  }

  findOpen(): Set<number> {
    const open = new Set<number>();
    const seen = new Set<number>();
    for (const id of this.#free) {
      if (seen.has(id)) continue;
      const run = this.#collectRun(id, seen);
      const metres = run.reduce((total, { line }) => total + line.length, 0);
      if (metres >= leastRunM || this.#isHighwayLink(run)) for (const edge of run) open.add(edge.id);
    }
    return open;
  }

  #collectRun(first: number, seen: Set<number>): RoadEdge[] {
    const { nodes, edges } = this.#network;
    const run: RoadEdge[] = [];
    const queue = [first];
    seen.add(first);
    for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
      run.push(edges[id]);
      const beyond = [edges[id].from, edges[id].to].filter((nodeId) => this.#isThrough(nodeId)).flatMap((nodeId) => nodes[nodeId].edges);
      for (const next of beyond) {
        if (!this.#free.has(next) || seen.has(next)) continue;
        seen.add(next);
        queue.push(next);
      }
    }
    return run;
  }

  #isHighwayLink(run: readonly RoadEdge[]): boolean {
    const { nodes, edges } = this.#network;
    const isJoined = run.some(({ from, to }) => [...nodes[from].edges, ...nodes[to].edges].some((id) => edges[id].isHighway));
    return isJoined && run.every(({ kind }) => kind === "trunk_link");
  }

  #isThrough(nodeId: number): boolean {
    const { nodes, edges, signals } = this.#network;
    const node = nodes[nodeId];
    const arms = node.edges.map((id) => edges[id]);
    if (!arms.every(({ id, isHighway }) => isHighway || this.#free.has(id)) || !isMerge(nodeId, arms)) return false;
    return arms.every(({ isBridge }) => isBridge) || signals.every(({ x, z }) => Math.hypot(x - node.x, z - node.z) > signalReachM);
  }

  #stopsHalfway({ line, halfWidth, isBridge }: RoadEdge): boolean {
    if (isBridge) return false;
    const { minX, maxX, minZ, maxZ } = boxOf(line.points);
    return this.#network.signals.some((signal: Point) => {
      if (signal.x < minX - halfWidth || signal.x > maxX + halfWidth || signal.z < minZ - halfWidth || signal.z > maxZ + halfWidth) return false;
      const { s, distance } = line.nearest(signal);
      return distance < halfWidth && s > signalReachM && s < line.length - signalReachM;
    });
  }
}

function isMerge(nodeId: number, arms: readonly RoadEdge[]): boolean {
  const [first, ...others] = arms.map(({ line, from }) => line.at(from === nodeId ? Math.min(ARM_M, line.length) : Math.max(0, line.length - ARM_M)));
  return others.every(({ dirX, dirZ }) => Math.abs(dirX * first.dirX + dirZ * first.dirZ) > MERGE_COSINE);
}
