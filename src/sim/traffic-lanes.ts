import roads from "../../config/roads.json";
import settings from "../../config/traffic.json";
import { distance, Polyline, type Pose } from "../geo/polyline";
import type { Point } from "../geo/projection";
import type { Random } from "../geo/random";
import type { City } from "../world/city";
import type { RoadIndex } from "../world/road-index";
import { junctionRadius, type RoadEdge, type RoadNetwork } from "../world/road-network";
import { HeightProfile } from "./height-profile";
import type { TrafficDriver } from "./traffic-driver";

export type Heading = 1 | -1;
export type JunctionRule = "free" | "yield" | "signal";
export type Leg = {
  id: number;
  lane: Lane;
  next?: Lane;
  track: Polyline;
  heights: HeightProfile;
  stopS: number;
  turnSpeed: number;
  share: number;
  path: readonly Point[];
  wrecks: Set<TrafficDriver>;
};
export type Roadblock = { wreck: TrafficDriver; from: number; to: number; since: number; side: number; room: number; ways: readonly number[] };
export type Demand = (edge: RoadEdge) => number;

type Stretch = { from: number; to: number };
type LanePlace = { edge: RoadEdge; heading: Heading; index: number; side: number; kerbShare: number };
type Course = "straight" | "left" | "right" | "back";
type Option = { to: Lane; course: Course; shift: number };

const LANE_SAMPLE_M = 6;
const CURVE_STEPS = 6;
const STOP_BEFORE_JUNCTION_M = 2.5;
const MIN_LANE_M = 1;
const MIN_TWO_WAY_HALF_WIDTH_M = 3.2;
const MAX_CONTROL_REACH_M = 25;
const DIRECTION_REACH_M = 15;
const SHALLOW_COSINE = 0.8;
const FORK_GAP_M = 0.4;
const FORK_STEP_M = 4;
const LONGEST_FORK_M = 75;
const LONGEST_SIGNAL_FORK_M = 10;
const FORK_SHARE = 0.4;
const STRAIGHT_COSINE = 0.7;
const SAME_LANE_M = 2.6;
const OVERLAP_SAMPLE_M = 12;
const OVERLAP_NOTICE_M = 40;
const OVERLAP_REACH_M = 6;
const OVERLAP_M = 2.4;
const OVERLAP_COSINE = 0.6;
const TRAP_DEPTH = 3;
const WAITING_ROOM_M = 14;
const LONG_PLAN = 3;
const LONGEST_PLAN = 9;
const TURN_COSINE = 0.85;
const TURN_SPEED = 6.5;
const SWERVE_AHEAD_M = 32;
const CLEAR_AFTER_M = 3;
const COURSE_SHARE: Record<Course, number> = { straight: 3, right: 1, left: 0.7, back: 0.02 };

export class Lane {
  readonly cars: TrafficDriver[] = [];
  readonly feeders: Lane[] = [];
  readonly expected = new Set<TrafficDriver>();
  roadblocks: readonly Roadblock[] = [];
  jam?: Roadblock;
  readonly id: number;
  readonly edge: RoadEdge;
  readonly heading: Heading;
  readonly index: number;
  readonly side: number;
  readonly kerbShare: number;
  readonly startNode: number;
  readonly endNode: number;
  readonly startsAt: number;
  readonly line: Polyline;
  readonly entry: Pose;
  readonly exit: Pose;
  legs?: readonly Leg[];
  shared?: Stretch;
  isFar = false;

  constructor(id: number, { edge, heading, index, side, kerbShare }: LanePlace, poses: readonly Pose[], startsAt: number) {
    this.id = id;
    this.edge = edge;
    this.heading = heading;
    this.index = index;
    this.side = side;
    this.kerbShare = kerbShare;
    this.startNode = heading === 1 ? edge.from : edge.to;
    this.endNode = heading === 1 ? edge.to : edge.from;
    this.startsAt = startsAt;
    this.line = new Polyline(poses);
    this.entry = poses[0];
    this.exit = poses[poses.length - 1];
  }

  get length(): number {
    return this.line.length;
  }

  obstruct(block: Roadblock): void {
    this.#setRoadblocks([...this.roadblocks, block].sort((a, b) => a.from - b.from));
  }

  clear(wreck: TrafficDriver): void {
    this.#setRoadblocks(this.roadblocks.filter((block) => block.wreck !== wreck));
  }

  leanPast(s: number, usual: number): number {
    const block = this.roadblocks.find(({ from, to }) => s > from - SWERVE_AHEAD_M && s < to + CLEAR_AFTER_M);
    if (!block || Math.abs(block.side - usual) >= block.room) return usual;
    return block.ways.reduce((best, way) => (Math.abs(way - usual) < Math.abs(best - usual) ? way : best), block.ways[0] ?? usual);
  }

  #setRoadblocks(blocks: readonly Roadblock[]): void {
    this.roadblocks = blocks;
    this.jam = blocks.find(({ ways }) => ways.length === 0);
  }

  isBeyond(point: Point, reach: number): boolean {
    const nearest = Math.min(...[this.entry, this.exit, this.line.at(this.length / 2)].map((pose) => distance(pose, point)));
    return nearest - this.length / 4 > reach;
  }

  get hasWaitingRoom(): boolean {
    return this.line.length >= WAITING_ROOM_M;
  }

  get last(): TrafficDriver | undefined {
    return this.cars[this.cars.length - 1];
  }
}

export class LaneMap {
  readonly #network: RoadNetwork;
  readonly #roads: RoadIndex;
  readonly #signalled: ReadonlyMap<number, unknown>;
  readonly #side: 1 | -1;
  readonly #closedEdges: ReadonlySet<number>;
  readonly #demand: Demand;
  readonly #lanes = new Map<number, readonly Lane[]>();
  readonly #rules = new Map<number, JunctionRule>();
  readonly #openEdges = new Map<number, readonly RoadEdge[]>();
  #nextId = 0;

  constructor({ network, roads: index, signals, drivingSide }: Pick<City, "network" | "roads" | "signals" | "drivingSide">, closedEdges: ReadonlySet<number>, demand: Demand) {
    this.#network = network;
    this.#roads = index;
    this.#signalled = signals.junctions;
    this.#side = drivingSide === "right" ? 1 : -1;
    this.#closedEdges = closedEdges;
    this.#demand = demand;
  }

  isOpen(edge: RoadEdge): boolean {
    const isWideEnough = edge.isOneway || edge.halfWidth >= MIN_TWO_WAY_HALF_WIDTH_M;
    return edge.hasTraffic && isWideEnough && !this.#closedEdges.has(edge.id);
  }

  lanesOf(edge: RoadEdge): readonly Lane[] {
    return edge.isOneway ? this.lanesAlong(edge, 1) : [...this.lanesAlong(edge, 1), ...this.lanesAlong(edge, -1)];
  }

  lanesAlong(edge: RoadEdge, heading: Heading): readonly Lane[] {
    const key = edge.id * 2 + (heading === 1 ? 0 : 1);
    const known = this.#lanes.get(key);
    if (known) return known;
    const count = heading === 1 ? edge.lanesForward : edge.lanesBackward;
    const free = this.#freeLaneOf(edge);
    const used = Array.from({ length: count }, (_, index) => index).filter((index) => index !== free);
    const lanes = used.map((index) => this.#layLane(edge, heading, index));
    this.#lanes.set(key, lanes);
    return lanes;
  }

  ruleAt(nodeId: number): JunctionRule {
    const known = this.#rules.get(nodeId);
    if (known) return known;
    const rule = this.#findRule(nodeId);
    this.#rules.set(nodeId, rule);
    return rule;
  }

  openEdgesAt(nodeId: number): readonly RoadEdge[] {
    const known = this.#openEdges.get(nodeId);
    if (known) return known;
    const edges = this.#network.nodes[nodeId].edges.map((id) => this.#network.edges[id]).filter((edge) => this.isOpen(edge));
    this.#openEdges.set(nodeId, edges);
    return edges;
  }

  chooseLeg(lane: Lane, random: Random, accepts: (leg: Leg) => boolean = () => true): Leg | undefined {
    const legs = this.legsFrom(lane).filter(accepts);
    let roll = random() * legs.reduce((total, { share }) => total + share, 0);
    return legs.find(({ share }) => (roll -= share) <= 0) ?? legs[legs.length - 1];
  }

  planAfter(leg: Leg, plan: Leg[], random: Random): Leg[] {
    let next = (plan[plan.length - 1] ?? leg).next;
    while (next && plan.length < LONGEST_PLAN && (plan.length === 0 || !next.hasWaitingRoom)) {
      const onward = this.chooseLeg(next, random, isWayOut(plan)) ?? this.chooseLeg(next, random);
      if (!onward) break;
      plan.push(onward);
      next = onward.next;
    }
    return plan;
  }

  legsFrom(lane: Lane): readonly Leg[] {
    lane.legs ??= this.#findLegs(lane);
    return lane.legs;
  }

  isShared({ leg, s, toStopLine }: Pick<TrafficDriver, "leg" | "s" | "toStopLine">): boolean {
    const { lane } = leg;
    lane.shared ??= this.#sharedStretch(lane);
    return (s > lane.shared.from && s < lane.shared.to) || (toStopLine < 0 && this.ruleAt(lane.endNode) === "free" && this.openEdgesAt(lane.endNode).length > 2);
  }

  #sharedStretch(lane: Lane): Stretch {
    const samples = Math.ceil(lane.length / OVERLAP_SAMPLE_M);
    const shared = Array.from({ length: samples + 1 }, (_, i) => (lane.length * i) / samples).filter((s) => this.#overlapsAnother(lane, lane.line.at(s)));
    return shared.length === 0 ? { from: Infinity, to: -Infinity } : { from: shared[0] - OVERLAP_NOTICE_M, to: shared[shared.length - 1] + OVERLAP_SAMPLE_M };
  }

  #overlapsAnother(lane: Lane, pose: Pose): boolean {
    return this.#roads.hitsNear(pose, lane.edge.halfWidth + OVERLAP_REACH_M).some(({ edge }) => {
      return edge.id !== lane.edge.id && this.isOpen(edge) && this.lanesOf(edge).some((other) => runsInto(pose, other));
    });
  }

  #findLegs(lane: Lane): readonly Leg[] {
    const stopS = lane.length;
    const onward = this.#roadsBeyond(lane);
    const possible = onward.map((edge) => this.#optionsInto(lane, edge));
    const siblings = this.lanesAlong(lane.edge, lane.heading);
    const proper = possible.flatMap((options) => options.filter((option) => isAllowed(lane, siblings, option, options)));
    const options = proper.length > 0 ? proper : possible.flatMap((lanes) => closestTo(lane, lanes));
    if (options.length === 0) return [{ id: this.#nextId++, lane, track: lane.line, heights: new HeightProfile(lane.line), stopS, turnSpeed: Infinity, share: 1, path: [], wrecks: new Set() }];
    return options.map((option) => {
      const { to, course } = option;
      const path = [lane.exit, ...curveBetween(lane.exit, to.entry)];
      const track = new Polyline([...lane.line.points, ...path.slice(1)]);
      if (!to.feeders.includes(lane)) to.feeders.push(lane);
      const rivals = options.filter((other) => other.to.edge === to.edge).length;
      const share = (this.#demand(to.edge) * COURSE_SHARE[course]) / rivals;
      return { id: this.#nextId++, lane, next: to, track, heights: new HeightProfile(track), stopS, turnSpeed: turnSpeedBetween(lane.exit, to.entry), share, path, wrecks: new Set<TrafficDriver>() };
    });
  }

  #roadsBeyond({ endNode, edge }: Lane): RoadEdge[] {
    if (this.#network.nodes[endNode].isBoundary) return [];
    const others = this.openEdgesAt(endNode).filter((other) => other.id !== edge.id && !this.#isTrap(other, endNode));
    return others.length > 0 || edge.isOneway ? others : [edge];
  }

  #isTrap(edge: RoadEdge, nodeId: number): boolean {
    if (!edge.isOneway) return false;
    return edge.from !== nodeId || this.leadsNowhere(edge);
  }

  leadsNowhere(edge: RoadEdge, depth = TRAP_DEPTH): boolean {
    if (!edge.isOneway || depth === 0 || this.#network.nodes[edge.to].isBoundary) return false;
    const onward = this.openEdgesAt(edge.to).filter((other) => other.id !== edge.id && !(other.isOneway && other.to === edge.to));
    return onward.every((other) => this.leadsNowhere(other, depth - 1));
  }

  #optionsInto(lane: Lane, edge: RoadEdge): Option[] {
    return headingsFrom(edge, lane.endNode).flatMap((heading) => this.lanesAlong(edge, heading).map((to) => optionBetween(lane, to)));
  }

  #findRule(nodeId: number): JunctionRule {
    if (this.#signalled.has(nodeId)) return "signal";
    const edges = this.openEdgesAt(nodeId);
    if (edges.length < 3) return "free";
    const node = this.#network.nodes[nodeId];
    const directions = edges.map((edge) => directionFrom(node, edge));
    const isAligned = directions.every((a) => directions.every((b) => Math.abs(a.x * b.x + a.z * b.z) > SHALLOW_COSINE));
    return isAligned && edges.every(({ isOneway }) => isOneway) ? "free" : "yield";
  }

  #layLane(edge: RoadEdge, heading: Heading, index: number): Lane {
    const { length } = edge.line;
    const nearTrim = this.#trimAt(edge, heading === 1 ? edge.from : edge.to);
    const farTrim = this.#trimAt(edge, heading === 1 ? edge.to : edge.from);
    const hasRoom = length - nearTrim - farTrim > MIN_LANE_M;
    const start = hasRoom ? nearTrim : (length - MIN_LANE_M) / 2;
    const end = hasRoom ? length - farTrim : (length + MIN_LANE_M) / 2;
    const count = Math.max(1, Math.ceil((end - start) / LANE_SAMPLE_M));
    const side = this.#sideOf(edge, heading, index);
    const poses = Array.from({ length: count + 1 }, (_, i) => {
      const travelled = start + ((end - start) * i) / count;
      const pose = edge.line.offsetAt(heading === 1 ? travelled : length - travelled, side * heading);
      return { ...pose, dirX: pose.dirX * heading, dirZ: pose.dirZ * heading };
    });
    return new Lane(this.#nextId++, { edge, heading, index, side, kerbShare: this.#kerbShareOf(edge, heading, index) }, poses, start);
  }

  #trimAt(edge: RoadEdge, nodeId: number): number {
    const isSignal = this.#signalled.has(nodeId);
    const others = this.openEdgesAt(nodeId).filter((other) => other.id !== edge.id);
    if (!isSignal && others.length < 2) return 0;
    const least = junctionRadius(this.#network, nodeId) + STOP_BEFORE_JUNCTION_M;
    const forks = others.filter((other) => other.rank >= edge.rank).map((other) => this.#forkLength(edge, other, nodeId, least));
    const longest = isSignal ? least + LONGEST_SIGNAL_FORK_M : LONGEST_FORK_M;
    return Math.max(least, Math.min(longest, edge.line.length * FORK_SHARE, Math.max(0, ...forks)));
  }

  #forkLength(edge: RoadEdge, other: RoadEdge, nodeId: number, from: number): number {
    const node = this.#network.nodes[nodeId];
    const [a, b] = [directionFrom(node, edge), directionFrom(node, other)];
    if (a.x * b.x + a.z * b.z < SHALLOW_COSINE) return 0;
    const needed = lanesHalfWidth(edge) + lanesHalfWidth(other) + FORK_GAP_M;
    const isFromStart = edge.from === nodeId;
    for (let reach = from; reach < LONGEST_FORK_M; reach += FORK_STEP_M) {
      const point = edge.line.at(isFromStart ? reach : edge.line.length - reach);
      if (other.line.nearest(point).distance >= needed) return reach;
    }
    return LONGEST_FORK_M;
  }

  #freeLaneOf(edge: RoadEdge): number | undefined {
    const count = edge.lanesForward + edge.lanesBackward;
    if (!edge.isOneway || count < 2 || laneWidth(edge) >= settings.lean.squeezedLaneM) return undefined;
    return this.#side === 1 ? 0 : count - 1;
  }

  #kerbShareOf(edge: RoadEdge, heading: Heading, index: number): number {
    const last = (heading === 1 ? edge.lanesForward : edge.lanesBackward) - 1;
    if (last <= 0) return 0.5;
    return edge.isOneway && this.#side === -1 ? 1 - index / last : index / last;
  }

  #sideOf(edge: RoadEdge, heading: Heading, index: number): number {
    const count = edge.lanesForward + edge.lanesBackward;
    const width = laneWidth(edge);
    if (edge.isOneway) return (index + 0.5 - count / 2) * width;
    const inner = heading === 1 ? edge.lanesForward : edge.lanesBackward;
    return this.#side * width * (Math.min(index, inner - 1) + 0.5);
  }
}

export function laneWidth(edge: RoadEdge): number {
  return Math.min(roads.laneWidthM, (edge.halfWidth * 2) / (edge.lanesForward + edge.lanesBackward));
}

function lanesHalfWidth(edge: RoadEdge): number {
  return (laneWidth(edge) * (edge.lanesForward + edge.lanesBackward)) / 2;
}

function directionFrom(node: Point & { id: number }, { line, from }: RoadEdge): Point {
  const reach = Math.min(DIRECTION_REACH_M, line.length);
  const { x, z } = line.at(from === node.id ? reach : line.length - reach);
  const span = Math.hypot(x - node.x, z - node.z) || 1;
  return { x: (x - node.x) / span, z: (z - node.z) / span };
}

function headingsFrom(edge: RoadEdge, nodeId: number): Heading[] {
  const headings: Heading[] = [];
  if (edge.from === nodeId) headings.push(1);
  if (edge.to === nodeId && !edge.isOneway) headings.push(-1);
  return headings;
}

function optionBetween({ exit }: Lane, to: Lane): Option {
  const { entry } = to;
  const along = exit.dirX * entry.dirX + exit.dirZ * entry.dirZ;
  const across = exit.dirX * entry.dirZ - exit.dirZ * entry.dirX;
  const shift = (entry.x - exit.x) * -exit.dirZ + (entry.z - exit.z) * exit.dirX;
  if (along > STRAIGHT_COSINE) return { to, course: "straight", shift };
  if (along < -STRAIGHT_COSINE) return { to, course: "back", shift };
  return { to, course: across > 0 ? "right" : "left", shift };
}

function isAllowed(lane: Lane, siblings: readonly Lane[], { to, course, shift }: Option, options: readonly Option[]): boolean {
  if (course === "straight") {
    if (Math.abs(shift) <= SAME_LANE_M) return true;
    const isNearestLane = siblings.every((other) => Math.abs(shift) <= Math.abs(shift + lane.side - other.side) + 0.01);
    return isNearestLane || (siblings.length === 1 && isNearest(shift, options));
  }
  const outwards = course === "right" ? 1 : -1;
  const isOnThatSide = siblings.every((other) => (lane.side - other.side) * outwards >= 0);
  const isInsideLane = options.every((other) => other.to.heading !== to.heading || (to.side - other.to.side) * outwards >= 0);
  return isOnThatSide && isInsideLane;
}

function isWayOut(plan: readonly Leg[]): (leg: Leg) => boolean {
  const isLong = plan.length >= LONG_PLAN;
  return ({ next }) => !next || (plan.every((leg) => leg.next !== next) && (!isLong || next.hasWaitingRoom));
}

function turnSpeedBetween(exit: Pose, entry: Pose): number {
  return exit.dirX * entry.dirX + exit.dirZ * entry.dirZ < TURN_COSINE ? TURN_SPEED : Infinity;
}

function runsInto(pose: Pose, { line }: Lane): boolean {
  const { distance: gap, point } = line.nearest(pose);
  return gap < OVERLAP_M && point.dirX * pose.dirX + point.dirZ * pose.dirZ > OVERLAP_COSINE;
}

function closestTo({ exit }: Lane, options: readonly Option[]): Option[] {
  const gapTo = ({ to }: Option) => distance(to.entry, exit);
  return options.length === 0 ? [] : [options.reduce((best, option) => (gapTo(option) < gapTo(best) ? option : best))];
}

function isNearest(shift: number, options: readonly Option[]): boolean {
  return options.every((other) => Math.abs(shift) <= Math.abs(other.shift));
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
