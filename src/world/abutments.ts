import settings from "../../config/road-grades.json";
import type { Point } from "../geo/projection";
import type { RoadEdge, RoadNetwork, RoadNode } from "./road-network";

type HeightAt = (point: Point) => number;
type Lift = { from: number; way: 1 | -1; metres: number };
type Arm = { edge: RoadEdge; nodeId: number };

const { nearM, farM, leastM, mostM, fadeM } = settings.abutments;
const STRAIGHT_COSINE = 0.7;
const ARM_M = 10;

export class Abutments {
  readonly #network: RoadNetwork;
  readonly #heightAt: HeightAt;
  readonly #lifts = new Map<number, Lift[]>();

  constructor(network: RoadNetwork, heightAt: HeightAt) {
    this.#network = network;
    this.#heightAt = heightAt;
    for (const node of network.nodes) {
      const metres = this.#dipAt(node);
      if (metres >= leastM) this.#raise(node.id, Math.min(mostM, metres));
    }
  }

  isRaised({ id }: RoadEdge): boolean {
    return this.#lifts.has(id);
  }

  liftAt({ id }: RoadEdge, s: number): number {
    const lifts = this.#lifts.get(id) ?? [];
    return lifts.reduce((most, { from, way, metres }) => Math.max(most, metres * fade((s - from) * way)), 0);
  }

  #dipAt(node: RoadNode): number {
    const arms = node.edges.map((id) => ({ edge: this.#network.edges[id], nodeId: node.id }));
    const bridges = arms.filter(({ edge }) => edge.isBridge);
    if (bridges.length === 0 || bridges.length === arms.length) return 0;
    const approaches = arms.filter(({ edge }) => isStreet(edge) && bridges.some((bridge) => isStraight(bridge, { edge, nodeId: node.id })));
    return Math.max(0, ...approaches.map((arm) => this.#expectedAt(arm) - this.#heightAt(node)));
  }

  #expectedAt(arm: Arm): number {
    const near = this.#heightAlong(arm, nearM);
    const far = this.#heightAlong(arm, farM);
    if (near === undefined || far === undefined) return -Infinity;
    return near + ((near - far) * nearM) / (farM - nearM);
  }

  #heightAlong({ edge, nodeId }: Arm, metres: number): number | undefined {
    if (metres <= edge.line.length) return this.#heightAt(edge.line.at(edge.from === nodeId ? metres : edge.line.length - metres));
    const end = edge.from === nodeId ? edge.to : edge.from;
    const beyond = this.#network.nodes[end].edges
      .map((id) => ({ edge: this.#network.edges[id], nodeId: end }))
      .find((next) => next.edge !== edge && isStreet(next.edge) && isStraight({ edge, nodeId: end }, next));
    return beyond && this.#heightAlong(beyond, metres - edge.line.length);
  }

  #raise(start: number, metres: number): void {
    const gone = new Map([[start, 0]]);
    for (const [nodeId, before] of gone) {
      for (const id of this.#network.nodes[nodeId].edges) {
        const { from, to, line, ...edge } = this.#network.edges[id];
        if (edge.isBridge || edge.isHighway) continue;
        const isForward = from === nodeId;
        const lift: Lift = isForward ? { from: -before, way: 1, metres } : { from: line.length + before, way: -1, metres };
        this.#lifts.set(id, [...(this.#lifts.get(id) ?? []), lift]);
        const end = isForward ? to : from;
        if (before + line.length < fadeM && !gone.has(end)) gone.set(end, before + line.length);
      }
    }
  }
}

function fade(metres: number): number {
  const t = Math.min(1, Math.max(0, metres / fadeM));
  return 1 - t * t * (3 - 2 * t);
}

function isStreet({ isBridge, isHighway }: RoadEdge): boolean {
  return !isBridge && !isHighway;
}

function isStraight(a: Arm, b: Arm): boolean {
  const [first, second] = [a, b].map(({ edge: { line, from }, nodeId }) => {
    const { dirX, dirZ } = line.at(from === nodeId ? Math.min(ARM_M, line.length / 2) : Math.max(line.length - ARM_M, line.length / 2));
    return from === nodeId ? { dirX, dirZ } : { dirX: -dirX, dirZ: -dirZ };
  });
  return first.dirX * second.dirX + first.dirZ * second.dirZ < -STRAIGHT_COSINE;
}
