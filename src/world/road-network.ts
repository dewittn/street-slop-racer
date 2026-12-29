import roads from "../../config/roads.json";
import { Polyline, distance, roundCorners } from "../geo/polyline";
import type { Area, Point } from "../geo/projection";
import { Projection } from "../geo/projection";
import { parseCount, type OsmData, type OsmNode, type OsmWay, type Tags } from "./osm";

export type RoadClass = keyof typeof roads.classes;

export type RoadNode = Point & { id: number; edges: number[]; isBoundary: boolean };

export type Reach = { step: number; left: readonly number[]; right: readonly number[] };

export type RoadEdge = {
  id: number;
  from: number;
  to: number;
  line: Polyline;
  kind: RoadClass;
  name: string;
  halfWidth: number;
  reach?: Reach;
  lanesForward: number;
  lanesBackward: number;
  isOneway: boolean;
  isBridge: boolean;
  isRamp: boolean;
  level: number;
  isHighway: boolean;
  hasSidewalk: boolean;
  hasTraffic: boolean;
  speed: number;
  rank: number;
};

export type RoadNetwork = { nodes: RoadNode[]; edges: RoadEdge[]; signals: Point[]; half: number };

type TrackPoint = Point & { osmId?: number };

export const DIRECTION_REACH_M = 1.2;
const MIN_EDGE_M = 1;
const JUNCTION_CLEARANCE_M = 5;
const KMH_PER_MS = 3.6;
const HIGHWAYS: ReadonlySet<RoadClass> = new Set(["motorway", "motorway_link"]);

export function buildRoadNetwork(data: OsmData, area: Area): RoadNetwork {
  const projection = new Projection(area);
  const half = area.size / 2;
  const ways = data.elements.filter((element): element is OsmWay => element.type === "way" && isDrivable(element.tags));
  const junctionIds = findJunctionIds(ways);
  const builder = new NetworkBuilder(half);
  for (const way of ways) {
    const track = way.geometry.map((position, i) => ({ ...projection.toLocal(position), osmId: way.nodes[i] }));
    const tags = way.tags ?? {};
    if (tags.oneway === "-1") track.reverse();
    for (const run of clipToSquare(track, half)) {
      for (const piece of splitAtJunctions(run, junctionIds)) builder.addEdge(piece, tags);
    }
  }

  const signals = data.elements
    .filter((element): element is OsmNode => element.type === "node" && element.tags?.highway === "traffic_signals")
    .map((node) => projection.toLocal(node));
  return { ...builder.result, signals, half };
}

class NetworkBuilder {
  readonly result: { nodes: RoadNode[]; edges: RoadEdge[] } = { nodes: [], edges: [] };
  readonly #nodesByOsmId = new Map<number, number>();
  readonly #half: number;

  constructor(half: number) {
    this.#half = half;
  }

  addEdge(track: TrackPoint[], tags: Tags): void {
    if (trackLength(track) < MIN_EDGE_M) return;
    const from = this.#nodeFor(track[0]);
    const to = this.#nodeFor(track[track.length - 1]);
    const id = this.result.edges.length;
    this.result.edges.push({ id, from, to, line: new Polyline(roundCorners(track)), ...describeRoad(tags) });
    this.result.nodes[from].edges.push(id);
    if (to !== from) this.result.nodes[to].edges.push(id);
  }

  #nodeFor(point: TrackPoint): number {
    const known = point.osmId === undefined ? undefined : this.#nodesByOsmId.get(point.osmId);
    if (known !== undefined) return known;
    const id = this.result.nodes.length;
    const isBoundary = Math.max(Math.abs(point.x), Math.abs(point.z)) > this.#half - 0.5;
    this.result.nodes.push({ id, x: point.x, z: point.z, edges: [], isBoundary });
    if (point.osmId !== undefined) this.#nodesByOsmId.set(point.osmId, id);
    return id;
  }
}

function isDrivable(tags: Tags | undefined): boolean {
  if (!tags?.highway || !(tags.highway in roads.classes)) return false;
  if (tags.area === "yes" || tags.access === "no" || tags.indoor === "yes") return false;
  if (tags.tunnel && tags.tunnel !== "no" && tags.tunnel !== "building_passage") return false;
  return !roads.skippedServiceKinds.includes(tags.service ?? "");
}

function describeRoad(tags: Tags): Omit<RoadEdge, "id" | "from" | "to" | "line"> {
  const kind = tags.highway as RoadClass;
  const spec = roads.classes[kind];
  const isOneway = ["yes", "1", "true", "-1"].includes(tags.oneway) || tags.junction === "roundabout";
  const lanes = Math.min(roads.maxLanes, Math.max(1, parseCount(tags.lanes) ?? (isOneway ? spec.onewayLanes : spec.lanes)));
  const lanesForward = isOneway ? lanes : Math.max(1, parseCount(tags["lanes:forward"]) ?? Math.floor(lanes / 2));
  const lanesBackward = isOneway ? 0 : Math.max(1, parseCount(tags["lanes:backward"]) ?? lanes - lanesForward);
  const width = Math.max(roads.minWidthM, lanes * roads.laneWidthM + spec.shoulderM * 2);
  const isBridge = Boolean(tags.bridge) && tags.bridge !== "no";
  return {
    kind,
    name: tags.name ?? tags.ref ?? "",
    halfWidth: width / 2,
    lanesForward,
    lanesBackward,
    isOneway,
    isBridge,
    isRamp: false,
    level: isBridge ? Math.max(1, parseCount(tags.layer) ?? 1) : 0,
    isHighway: HIGHWAYS.has(kind),
    hasSidewalk: spec.sidewalk && tags.sidewalk !== "no",
    hasTraffic: spec.traffic,
    speed: spec.speedKmh / KMH_PER_MS,
    rank: spec.rank,
  };
}

function findJunctionIds(ways: OsmWay[]): Set<number> {
  const uses = new Map<number, number>();
  for (const { nodes } of ways) {
    nodes.forEach((id, i) => {
      const isEnd = i === 0 || i === nodes.length - 1;
      uses.set(id, (uses.get(id) ?? 0) + (isEnd ? 2 : 1));
    });
  }
  return new Set([...uses].filter(([, count]) => count > 1).map(([id]) => id));
}

function splitAtJunctions(track: TrackPoint[], junctionIds: Set<number>): TrackPoint[][] {
  const pieces: TrackPoint[][] = [];
  let current: TrackPoint[] = [track[0]];
  for (let i = 1; i < track.length; i++) {
    current.push(track[i]);
    const { osmId } = track[i];
    const isJunction = osmId !== undefined && junctionIds.has(osmId);
    if (!isJunction && i < track.length - 1) continue;
    pieces.push(current);
    current = [track[i]];
  }
  return pieces;
}

export function clipToSquare(track: TrackPoint[], half: number): TrackPoint[][] {
  const runs: TrackPoint[][] = [];
  let run: TrackPoint[] = [];
  const finishRun = () => {
    if (run.length > 1) runs.push(run);
    run = [];
  };
  for (let i = 0; i < track.length - 1; i++) {
    const span = clipSegment(track[i], track[i + 1], half);
    if (!span) {
      finishRun();
      continue;
    }
    if (run.length === 0) run.push(span[0] === 0 ? track[i] : along(track[i], track[i + 1], span[0]));
    run.push(span[1] === 1 ? track[i + 1] : along(track[i], track[i + 1], span[1]));
    if (span[1] < 1) finishRun();
  }
  finishRun();
  return runs;
}

function clipSegment(a: Point, b: Point, half: number): [number, number] | undefined {
  let enter = 0;
  let leave = 1;
  const limits = [
    [a.x - b.x, a.x + half],
    [b.x - a.x, half - a.x],
    [a.z - b.z, a.z + half],
    [b.z - a.z, half - a.z],
  ];
  for (const [direction, room] of limits) {
    if (direction === 0 && room < 0) return undefined;
    if (direction === 0) continue;
    const t = room / direction;
    if (direction < 0) enter = Math.max(enter, t);
    else leave = Math.min(leave, t);
  }
  return enter < leave ? [enter, leave] : undefined;
}

function along(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}

function trackLength(track: TrackPoint[]): number {
  return track.slice(1).reduce((total, point, i) => total + distance(track[i], point), 0);
}

export function alongSidewalk(network: RoadNetwork, edge: RoadEdge, spacing: number, visit: (s: number) => void): void {
  const start = junctionRadius(network, edge.from) + JUNCTION_CLEARANCE_M;
  const end = edge.line.length - junctionRadius(network, edge.to) - JUNCTION_CLEARANCE_M;
  for (let s = start + spacing * 0.3; s < end; s += spacing) visit(s);
}

export function laneWidth({ halfWidth, lanesForward, lanesBackward }: Pick<RoadEdge, "halfWidth" | "lanesForward" | "lanesBackward">): number {
  return Math.min(roads.laneWidthM, (halfWidth * 2) / (lanesForward + lanesBackward));
}

export function reachAt({ halfWidth, reach }: RoadEdge, s: number, side: number): number {
  if (!reach) return halfWidth;
  const widths = side < 0 ? reach.left : reach.right;
  const position = Math.min(widths.length - 1, Math.max(0, s / reach.step));
  const index = Math.min(widths.length - 2, Math.floor(position));
  return widths[index] + (widths[index + 1] - widths[index]) * (position - index);
}

export function widestReach({ halfWidth, reach }: RoadEdge): number {
  return reach ? Math.max(...reach.left, ...reach.right) : halfWidth;
}

export function junctionRadius(network: RoadNetwork, nodeId: number): number {
  const { edges } = network.nodes[nodeId];
  if (edges.length < 3) return 0;
  return Math.max(...edges.map((id) => network.edges[id].halfWidth));
}

export function nearestRoad(network: RoadNetwork, point: Point, accepts: (edge: RoadEdge) => boolean = () => true) {
  let best: { edge: RoadEdge; s: number; distance: number } | undefined;
  for (const edge of network.edges) {
    if (!accepts(edge)) continue;
    const { s, distance: gap } = edge.line.nearest(point);
    if (!best || gap < best.distance) best = { edge, s, distance: gap };
  }
  return best;
}
