import rules from "../../config/race.json";
import { Polyline, distance } from "../geo/polyline";
import type { Point } from "../geo/projection";
import { nearestRoad, type RoadNetwork } from "../world/road-network";
import { planFreeDrive } from "./free-drive";
import { findPath, type PathLimits, type Span } from "./path-search";
import type { Anchor, CourseDraft, Gate, GateKind, Heading, Route, RoutePlan, RouteProblem, Turn } from "./types";

export type Leg = { spans: Span[]; endsAt: number };
export type LegStyle = { startHeading?: Heading; dislike?: (edgeId: number) => number; trunk?: Span[] };
type Frame = Pick<Route, "line" | "isCircuit" | "startS" | "lapLength">;
type Course = { line: Polyline; spans: Span[]; stops: number[] };

const DEFAULT_SNAP_M = 60;
const REVERSED_LOOP_COST_M = 5000;
export const GRID_DEPTH_M = 30;
const FINISH_MARGIN_M = 1;
const SAMPLE_M = 4;
const SMOOTH_REACH = 2;
const SMOOTH_PASSES = 2;
const TURN_REACH_M = 14;
const TURN_ANGLE = 0.6;
const GATE_AFTER_TURN_M = 26;
const MIN_GATE_GAP_M = 90;
const GATE_KERB_M = 1;
const STOP_SEARCH_M = 80;
const STOP_DRIFT_M = 30;

export function snapToRoad(network: RoadNetwork, point: Point, maxDistance = DEFAULT_SNAP_M): Anchor | undefined {
  const hit = nearestRoad(network, point);
  if (!hit || hit.distance > maxDistance) return undefined;
  const { x, z } = hit.edge.line.at(hit.s);
  return { x, z, edgeId: hit.edge.id, s: hit.s };
}

export function planRoute(network: RoadNetwork, draft: CourseDraft): RoutePlan {
  if (draft.isFree) return planFreeDrive(network, draft);
  const missing = missingPiece(draft);
  if (missing) return { problem: missing };

  const legs = draft.isCircuit ? shortestLoop(network, draft) : traceLegs(network, draft);
  return legs ? routeAlong(network, draft, legs) : { problem: "no-path" };
}

export function routeAlong(network: RoadNetwork, draft: CourseDraft, legs: Leg[]): RoutePlan {
  const course = joinLegs(network, draft, legs);
  if (!course) return { problem: "no-path" };
  if (course.line.length < rules.minRouteM) return { problem: "too-short" };
  return { route: describeRoute(network, course, draft) };
}

function missingPiece({ start, finish, stops, isCircuit }: CourseDraft): RouteProblem | undefined {
  if (!start) return "needs-start";
  if (isCircuit) return stops.length === 0 ? "needs-stop" : undefined;
  return finish ? undefined : "needs-finish";
}

function joinLegs(network: RoadNetwork, draft: CourseDraft, legs: Leg[]): Course | undefined {
  const travelled = legs[legs.length - 1].endsAt;
  const spans = legs.flatMap((leg) => leg.spans);
  const raw = pointsAlong(network, spans);
  if (raw.length < 2 || travelled < 1) return undefined;
  const line = smoothLine(new Polyline(raw), draft.isCircuit);
  const scale = line.length / travelled;
  const stops = draft.stops.map((stop, i) => {
    const about = legs[i].endsAt * scale;
    return line.nearest(stop, Math.max(0, about - STOP_DRIFT_M), Math.min(line.length, about + STOP_DRIFT_M)).s;
  });
  return { line, spans, stops };
}

function shortestLoop(network: RoadNetwork, draft: CourseDraft): Leg[] | undefined {
  const headings: readonly Heading[] = draft.startHeading ? [draft.startHeading] : [1, -1];
  const loops = headings.flatMap((startHeading) => {
    const legs = traceLegs(network, draft, { startHeading });
    return legs ? [legs] : [];
  });
  const lengthOf = (legs: Leg[]) => legs[legs.length - 1].endsAt + (closesSmoothly(legs) ? 0 : REVERSED_LOOP_COST_M);
  return loops.sort((a, b) => lengthOf(a) - lengthOf(b))[0];
}

function closesSmoothly(legs: Leg[]): boolean {
  const { spans } = legs[legs.length - 1];
  return legs[0].spans[0].heading === spans[spans.length - 1].heading;
}

export function traceLegs(network: RoadNetwork, draft: CourseDraft, style: LegStyle = {}): Leg[] | undefined {
  const { startHeading, dislike, trunk } = style;
  const { start, finish, stops, isCircuit, closedEdges } = draft;
  const anchors = [start, ...stops, isCircuit ? start : finish] as Anchor[];
  const legs: Leg[] = [];
  let leaveHeading = startHeading;
  let endsAt = 0;
  for (let i = 0; i < anchors.length - 1; i++) {
    const arriveHeading = i === anchors.length - 2 ? startHeading : undefined;
    const mustLeave = i === 0 ? draft.startHeading : undefined;
    const limits = { closedEdges, mustLeave, leaveHeading, arriveHeading, dislike };
    const spans = i === 0 && trunk ? extendTrunk(network, trunk, anchors[1], limits) : findPath(network, anchors[i], anchors[i + 1], limits);
    if (!spans) return undefined;
    endsAt += spans.reduce((total, { fromS, toS }) => total + Math.abs(toS - fromS), 0);
    leaveHeading = spans[spans.length - 1].heading;
    legs.push({ spans, endsAt });
  }
  return legs;
}

function extendTrunk(network: RoadNetwork, trunk: Span[], to: Anchor, limits: PathLimits): Span[] | undefined {
  const { edgeId, toS, heading } = trunk[trunk.length - 1];
  if (edgeId === to.edgeId && toS === to.s) return trunk;
  const from = { ...network.edges[edgeId].line.at(toS), edgeId, s: toS };
  const rest = findPath(network, from, to, { ...limits, mustLeave: undefined, leaveHeading: heading });
  return rest && [...trunk, ...rest.filter((span) => span.fromS !== span.toS)];
}

export function pointsAlong(network: RoadNetwork, spans: readonly Span[]): Point[] {
  return spans.flatMap(({ edgeId, fromS, toS, heading }) => {
    const { line } = network.edges[edgeId];
    return heading === 1 ? line.slice(fromS, toS) : line.slice(toS, fromS).reverse();
  });
}

function smoothLine(line: Polyline, isLoop: boolean): Polyline {
  let points: Point[] = line.resampled(SAMPLE_M).map(({ x, z }) => ({ x, z }));
  if (isLoop) points.pop();
  for (let pass = 0; pass < SMOOTH_PASSES; pass++) {
    const current = points;
    points = current.map((_, i) => averageAround(current, i, isLoop));
  }
  if (isLoop) points.push({ ...points[0] });
  return new Polyline(points);
}

function averageAround(points: readonly Point[], index: number, isLoop: boolean): Point {
  const count = points.length;
  const reach = isLoop ? SMOOTH_REACH : Math.min(SMOOTH_REACH, index, count - 1 - index);
  const total = { x: 0, z: 0 };
  for (let offset = -reach; offset <= reach; offset++) {
    const point = points[(index + offset + count) % count];
    total.x += point.x;
    total.z += point.z;
  }
  return { x: total.x / (reach * 2 + 1), z: total.z / (reach * 2 + 1) };
}

function describeRoute(network: RoadNetwork, course: Course, draft: CourseDraft): Route {
  const { line } = course;
  const { isCircuit } = draft;
  const isOpen = draft.isOpen && !isCircuit;
  const laps = isCircuit ? Math.max(1, draft.laps) : 1;
  const lapLength = isCircuit ? line.length : line.length - FINISH_MARGIN_M - GRID_DEPTH_M;
  const frame = { line, isCircuit, isOpen, startS: GRID_DEPTH_M, lapLength };
  const turns = isOpen ? [] : findTurns(line, isCircuit);
  const checkpoints = isOpen ? placedCheckpoints(frame, course.stops) : checkpointPositions(frame, turns, course.stops);
  const gateAt = (s: number, kind: GateKind): Gate => {
    const pose = line.at(isCircuit ? s % line.length : s);
    const { edgeId, halfWidth } = roadAt(network, course.spans, pose);
    return { ...pose, s, kind, edgeId, halfWidth: halfWidth + GATE_KERB_M };
  };
  return {
    ...frame,
    laps,
    raceLength: lapLength * laps,
    gates: [
      gateAt(GRID_DEPTH_M, "start"),
      ...checkpoints.map((s) => gateAt(s, "checkpoint")),
      gateAt(GRID_DEPTH_M + lapLength, "finish"),
    ],
    turns,
    edgeIds: [...new Set(course.spans.map((span) => span.edgeId))],
  };
}

function placedCheckpoints({ startS, lapLength }: Frame, stops: number[]): number[] {
  return stops.map((s) => Math.min(startS + lapLength - 1, Math.max(startS + 1, s)));
}

function checkpointPositions(frame: Frame, turns: Turn[], stops: number[]): number[] {
  const { startS, lapLength, line, isCircuit } = frame;
  const finishS = startS + lapLength;
  const unwrap = (s: number) => (isCircuit && s < startS ? s + line.length : s);
  const isUsable = (s: number) => s > startS + MIN_GATE_GAP_M && s < finishS - MIN_GATE_GAP_M;
  const chosen = stops.map(unwrap).filter((s) => s > startS + STOP_SEARCH_M / 4 && s < finishS - STOP_SEARCH_M / 4);
  for (const turn of turns) {
    const s = unwrap(turn.s + GATE_AFTER_TURN_M);
    if (isUsable(s) && chosen.every((other) => Math.abs(other - s) > MIN_GATE_GAP_M)) chosen.push(s);
  }
  chosen.sort((a, b) => a - b);
  return fillGaps([startS, ...chosen, finishS]).slice(1, -1);
}

function fillGaps(positions: number[]): number[] {
  return positions.flatMap((s, i) => {
    if (i === 0) return [s];
    const gap = s - positions[i - 1];
    const pieces = Math.max(1, Math.round(gap / rules.checkpointSpacingM));
    return Array.from({ length: pieces }, (_, piece) => positions[i - 1] + (gap * (piece + 1)) / pieces);
  });
}

export function findTurns(line: Polyline, isLoop: boolean): Turn[] {
  const wrap = (s: number) => (isLoop ? (s + line.length) % line.length : s);
  const turns: Turn[] = [];
  let sharpest: Turn | undefined;
  for (let s = isLoop ? 0 : TURN_REACH_M; s < line.length - (isLoop ? 0 : TURN_REACH_M); s += SAMPLE_M / 2) {
    const before = line.at(wrap(s - TURN_REACH_M));
    const after = line.at(wrap(s + TURN_REACH_M));
    const angle = Math.atan2(before.dirX * after.dirZ - before.dirZ * after.dirX, before.dirX * after.dirX + before.dirZ * after.dirZ);
    const isTurning = Math.abs(angle) > TURN_ANGLE;
    if (sharpest && (!isTurning || Math.sign(angle) !== Math.sign(sharpest.angle))) {
      turns.push(sharpest);
      sharpest = undefined;
    }
    if (!isTurning || (sharpest && Math.abs(sharpest.angle) >= Math.abs(angle))) continue;
    const { x, z } = line.at(s);
    sharpest = { x, z, s, dirX: before.dirX, dirZ: before.dirZ, angle, direction: angle > 0 ? "right" : "left" };
  }
  if (sharpest) turns.push(sharpest);
  return turns;
}

function roadAt(network: RoadNetwork, spans: Span[], point: Point): { edgeId: number; halfWidth: number } {
  let best = { gap: Infinity, halfWidth: 0, edgeId: spans[0].edgeId };
  for (const { edgeId } of spans) {
    const { line, halfWidth } = network.edges[edgeId];
    const nearest = line.nearest(point);
    const gap = distance(point, nearest.point);
    if (gap < best.gap - 0.5 || (gap < best.gap + 0.5 && halfWidth > best.halfWidth)) best = { gap, halfWidth, edgeId };
  }
  return best;
}

export function wrapRouteS(route: Route, s: number): number {
  if (!route.isCircuit) return Math.min(route.line.length, Math.max(0, s));
  return ((s % route.line.length) + route.line.length) % route.line.length;
}
