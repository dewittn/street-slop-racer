import roads from "../../config/roads.json";
import { Polyline, type Pose } from "../geo/polyline";
import type { Point } from "../geo/projection";
import { pick, type Random } from "../geo/random";
import type { DrivingSide } from "../world/city";
import { junctionRadius, type RoadEdge, type RoadNetwork } from "../world/road-network";

export type LaneRef = { edge: RoadEdge; heading: 1 | -1; lane: number };
export type Leg = { lane: LaneRef; next?: LaneRef; track: Polyline; stopS: number; nodeId: number };

const LANE_SAMPLE_M = 6;
const CURVE_STEPS = 6;
const STOP_BEFORE_JUNCTION_M = 2.5;
const MIN_LANE_M = 1;
const MIN_TWO_WAY_HALF_WIDTH_M = 3.2;
const MAX_CONTROL_REACH_M = 25;

export class LaneMap {
  readonly #network: RoadNetwork;
  readonly #side: 1 | -1;
  readonly #closedEdges: ReadonlySet<number>;

  constructor(network: RoadNetwork, drivingSide: DrivingSide, closedEdges: ReadonlySet<number>) {
    this.#network = network;
    this.#side = drivingSide === "right" ? 1 : -1;
    this.#closedEdges = closedEdges;
  }

  isOpen(edge: RoadEdge): boolean {
    const isWideEnough = edge.isOneway || edge.halfWidth >= MIN_TWO_WAY_HALF_WIDTH_M;
    return edge.hasTraffic && isWideEnough && !this.#closedEdges.has(edge.id);
  }

  randomLane(edge: RoadEdge, random: Random): LaneRef {
    const isForward = edge.isOneway || random() < 0.5;
    const count = isForward ? edge.lanesForward : edge.lanesBackward;
    return { edge, heading: isForward ? 1 : -1, lane: Math.floor(random() * count) };
  }

  buildLeg(lane: LaneRef, random: Random, startAt?: Point): Leg {
    const next = this.#chooseNext(lane, random);
    const poses = this.#lanePoses(lane);
    const points: Point[] = startAt ? [startAt, ...poses.slice(1)] : [...poses];
    const stopS = new Polyline(points).length;
    if (next) points.push(...curveBetween(poses[poses.length - 1], this.#lanePoses(next)[0]));
    return { lane, next, track: new Polyline(points), stopS, nodeId: endNode(lane) };
  }

  #chooseNext(lane: LaneRef, random: Random): LaneRef | undefined {
    const node = this.#network.nodes[endNode(lane)];
    if (node.isBoundary) return undefined;
    const options = node.edges
      .map((id) => this.#network.edges[id])
      .filter((edge) => edge.id !== lane.edge.id && this.isOpen(edge))
      .flatMap((edge) => headingsFrom(edge, node.id).map((heading) => ({ edge, heading })));
    if (options.length === 0) return undefined;
    const { edge, heading } = pick(options, random);
    const count = heading === 1 ? edge.lanesForward : edge.lanesBackward;
    return { edge, heading, lane: Math.min(lane.lane, count - 1) };
  }

  #lanePoses(lane: LaneRef): Pose[] {
    const { edge, heading } = lane;
    const { length } = edge.line;
    const nearRadius = this.#clearance(heading === 1 ? edge.from : edge.to);
    const farRadius = this.#clearance(heading === 1 ? edge.to : edge.from);
    const room = length - nearRadius - farRadius;
    const start = room > MIN_LANE_M ? nearRadius : (length - MIN_LANE_M) / 2;
    const end = room > MIN_LANE_M ? length - farRadius : (length + MIN_LANE_M) / 2;
    const count = Math.max(1, Math.ceil((end - start) / LANE_SAMPLE_M));
    const offset = this.#laneOffset(lane);
    return Array.from({ length: count + 1 }, (_, i) => {
      const travelled = start + ((end - start) * i) / count;
      const pose = edge.line.offsetAt(heading === 1 ? travelled : length - travelled, offset * heading);
      return { ...pose, dirX: pose.dirX * heading, dirZ: pose.dirZ * heading };
    });
  }

  #clearance(nodeId: number): number {
    const radius = junctionRadius(this.#network, nodeId);
    return radius > 0 ? radius + STOP_BEFORE_JUNCTION_M : 0;
  }

  #laneOffset({ edge, heading, lane }: LaneRef): number {
    const count = edge.lanesForward + edge.lanesBackward;
    const width = Math.min(roads.laneWidthM, (edge.halfWidth * 2) / count);
    if (edge.isOneway) return (lane + 0.5 - count / 2) * width;
    const inner = heading === 1 ? edge.lanesForward : edge.lanesBackward;
    return this.#side * width * (Math.min(lane, inner - 1) + 0.5);
  }
}

function endNode({ edge, heading }: LaneRef): number {
  return heading === 1 ? edge.to : edge.from;
}

function headingsFrom(edge: RoadEdge, nodeId: number): (1 | -1)[] {
  const headings: (1 | -1)[] = [];
  if (edge.from === nodeId) headings.push(1);
  if (edge.to === nodeId && !edge.isOneway) headings.push(-1);
  return headings;
}

function curveBetween(from: Pose, to: Pose): Point[] {
  const control = controlPoint(from, to);
  return Array.from({ length: CURVE_STEPS }, (_, i) => {
    const t = (i + 1) / CURVE_STEPS;
    const a = (1 - t) ** 2;
    const b = 2 * (1 - t) * t;
    const c = t * t;
    return { x: a * from.x + b * control.x + c * to.x, z: a * from.z + b * control.z + c * to.z };
  });
}

function controlPoint(from: Pose, to: Pose): Point {
  const middle = { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 };
  const cross = from.dirX * to.dirZ - from.dirZ * to.dirX;
  if (Math.abs(cross) < 0.2) return middle;
  const reach = ((to.x - from.x) * to.dirZ - (to.z - from.z) * to.dirX) / cross;
  if (reach < 0 || reach > MAX_CONTROL_REACH_M) return middle;
  return { x: from.x + from.dirX * reach, z: from.z + from.dirZ * reach };
}
