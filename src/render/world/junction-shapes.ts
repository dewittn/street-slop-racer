import type { Point } from "../../geo/projection";
import { junctionRadius, reachAt, type RoadEdge, type RoadNetwork } from "../../world/road-network";
import { look } from "./look";

export type Arm = { edge: RoadEdge; isStart: boolean; dirX: number; dirZ: number; angle: number; halfWidth: number };
export type EdgeEnd = { edge: RoadEdge; isStart: boolean };

const DIRECTION_REACH_M = 8;
const STRAIGHT_COSINE = -0.966;
const PARALLEL_COSINE = 0.94;
const MAX_REACH_M = 26;
const MAX_FILLET_M = 5;
const FILLET_STEPS = 5;
const ARC_STEP = 0.35;

export class JunctionShapes {
  readonly #network: RoadNetwork;
  readonly #arms = new Map<number, Arm[]>();

  constructor(network: RoadNetwork) {
    this.#network = network;
  }

  armsAt(nodeId: number): readonly Arm[] {
    const known = this.#arms.get(nodeId);
    if (known) return known;
    const arms = armsAt(this.#network, nodeId);
    this.#arms.set(nodeId, arms);
    return arms;
  }

  markingReach({ edge, isStart }: EdgeEnd, isSignalled: boolean): number {
    const reach = this.#reach(edge, isStart, (other) => other.rank > 0 || edge.rank === 0);
    const nodeId = isStart ? edge.from : edge.to;
    return isSignalled ? Math.max(reach, junctionRadius(this.#network, nodeId)) : reach;
  }

  asphaltOutline(nodeId: number): Point[] {
    const node = this.#network.nodes[nodeId];
    const arms = this.armsAt(nodeId);
    return arms.flatMap((arm, i) => gapOutline(node, arm, arms[(i + 1) % arms.length], cornerRadius(arm, arms[(i + 1) % arms.length])));
  }

  sidewalkWedges(nodeId: number, sidewalkWidth: number): Point[][] {
    const node = this.#network.nodes[nodeId];
    const arms = this.armsAt(nodeId);
    return arms.flatMap((arm, i) => {
      const next = arms[(i + 1) % arms.length];
      if (!arm.edge.hasSidewalk || !next.edge.hasSidewalk || turnBetween(arm, next) <= Math.PI) return [];
      return [arcAround(node, widened(arm, sidewalkWidth), widened(next, sidewalkWidth))];
    });
  }

  #reach(edge: RoadEdge, isStart: boolean, counts: (other: RoadEdge) => boolean): number {
    const arms = this.armsAt(isStart ? edge.from : edge.to);
    const self = arms.find((arm) => arm.edge === edge && arm.isStart === isStart);
    if (!self) return 0;
    const reaches = arms.filter((arm) => arm !== self && counts(arm.edge)).map((arm) => clearanceFrom(self, arm));
    return Math.min(MAX_REACH_M, edge.line.length * 0.45, Math.max(0, ...reaches));
  }
}

function armsAt(network: RoadNetwork, nodeId: number): Arm[] {
  const node = network.nodes[nodeId];
  return node.edges
    .flatMap((id) => {
      const edge = network.edges[id];
      const ends: EdgeEnd[] = [];
      if (edge.from === nodeId) ends.push({ edge, isStart: true });
      if (edge.to === nodeId) ends.push({ edge, isStart: false });
      return ends;
    })
    .map(({ edge, isStart }) => {
      const reach = Math.min(DIRECTION_REACH_M, edge.line.length / 2);
      const ahead = edge.line.at(isStart ? reach : edge.line.length - reach);
      const length = Math.hypot(ahead.x - node.x, ahead.z - node.z) || 1;
      const dirX = (ahead.x - node.x) / length;
      const dirZ = (ahead.z - node.z) / length;
      return { edge, isStart, dirX, dirZ, angle: Math.atan2(dirZ, dirX), halfWidth: widthAtEnd(edge, isStart) };
    })
    .sort((a, b) => a.angle - b.angle);
}

function widthAtEnd(edge: RoadEdge, isStart: boolean): number {
  const s = isStart ? 0 : edge.line.length;
  return Math.max(reachAt(edge, s, -1), reachAt(edge, s, 1));
}

function clearanceFrom(self: Arm, other: Arm): number {
  const cosine = self.dirX * other.dirX + self.dirZ * other.dirZ;
  if (cosine < STRAIGHT_COSINE || cosine > PARALLEL_COSINE) return 0;
  return (other.halfWidth + self.halfWidth * cosine) / Math.sqrt(1 - cosine * cosine);
}

function cornerRadius(a: Arm, b: Arm): number {
  const isAlley = a.edge.rank === 0 || b.edge.rank === 0;
  return isAlley ? look.streets.alleyCornerRadiusM : look.streets.cornerRadiusM;
}

function turnBetween(from: Arm, to: Arm): number {
  const turn = to.angle - from.angle;
  return turn > 0 ? turn : turn + Math.PI * 2;
}

function widened(arm: Arm, extra: number): Arm {
  return { ...arm, halfWidth: arm.halfWidth + extra };
}

function gapOutline(node: Point, arm: Arm, next: Arm, radius: number): Point[] {
  const turn = turnBetween(arm, next);
  const cosine = arm.dirX * next.dirX + arm.dirZ * next.dirZ;
  if (turn >= Math.PI || cosine < STRAIGHT_COSINE) return arcAround(node, arm, next);
  const reach = clearanceFrom(arm, next);
  const nextReach = clearanceFrom(next, arm);
  const isFar = reach > arm.edge.line.length || nextReach > next.edge.line.length;
  if (cosine > PARALLEL_COSINE || isFar) return [rightOf(node, arm, 0), leftOf(node, next, 0)];
  const fillet = Math.min(MAX_FILLET_M, radius / Math.tan(turn / 2));
  const start = rightOf(node, arm, reach + fillet);
  const corner = rightOf(node, arm, reach);
  const end = leftOf(node, next, nextReach + fillet);
  return Array.from({ length: FILLET_STEPS + 1 }, (_, i) => curvePoint(start, corner, end, i / FILLET_STEPS));
}

function arcAround(node: Point, arm: Arm, next: Arm): Point[] {
  const turn = turnBetween(arm, next);
  const sweep = Math.max(0, turn - Math.PI);
  const steps = Math.ceil(sweep / ARC_STEP) + 1;
  const first = arm.angle + Math.PI / 2;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = first + (sweep * i) / steps;
    const radius = arm.halfWidth + ((next.halfWidth - arm.halfWidth) * i) / steps;
    return { x: node.x + Math.cos(angle) * radius, z: node.z + Math.sin(angle) * radius };
  });
}

function rightOf(node: Point, { dirX, dirZ, halfWidth }: Arm, along: number): Point {
  return { x: node.x + dirX * along - dirZ * halfWidth, z: node.z + dirZ * along + dirX * halfWidth };
}

function leftOf(node: Point, { dirX, dirZ, halfWidth }: Arm, along: number): Point {
  return { x: node.x + dirX * along + dirZ * halfWidth, z: node.z + dirZ * along - dirX * halfWidth };
}

function curvePoint(a: Point, b: Point, c: Point, t: number): Point {
  const [first, second, third] = [(1 - t) ** 2, 2 * t * (1 - t), t * t];
  return { x: a.x * first + b.x * second + c.x * third, z: a.z * first + b.z * second + c.z * third };
}
