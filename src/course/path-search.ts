import { MinQueue } from "../geo/min-queue";
import { distance } from "../geo/polyline";
import type { RoadEdge, RoadNetwork } from "../world/road-network";
import type { Anchor, Heading } from "./types";

export type Span = { edgeId: number; fromS: number; toS: number; heading: Heading };

const WRONG_WAY_FACTOR = 1.4;
const SERVICE_FACTOR = 1.6;
const TURN_BACK_COST_M = 600;
const TURN_COSINE = 0.82;

type Step = { edgeId: number; heading: Heading; cost: number; previous?: Step };

export type PathLimits = {
  closedEdges: ReadonlySet<number>;
  mustLeave?: Heading;
  leaveHeading?: Heading;
  arriveHeading?: Heading;
  dislike?: (edgeId: number) => number;
  turnCostM?: number;
  wrongWayHighwayFactor?: number;
  isAimed?: boolean;
};

type ToGo = (nodeId: number) => number;

export function findPath(network: RoadNetwork, from: Anchor, to: Anchor, limits: PathLimits): Span[] | undefined {
  const { closedEdges, mustLeave, leaveHeading, isAimed = false } = limits;
  const costFactor = costFactorFor(limits);
  const toGo: ToGo = isAimed ? (nodeId) => distance(network.nodes[nodeId], to) : () => 0;
  if (closedEdges.has(from.edgeId) || closedEdges.has(to.edgeId)) return undefined;
  const queue = new MinQueue<Step>();
  const settled = new Set<number>();
  let best = directStep(from, to, network, limits);
  for (const heading of mustLeave ? [mustLeave] : ([1, -1] as const)) {
    const edge = network.edges[from.edgeId];
    const remaining = heading === 1 ? edge.line.length - from.s : from.s;
    const cost = remaining * costFactor(edge, heading) + turnBackCost(heading, leaveHeading) + toGo(endOf(edge, heading));
    queue.push({ edgeId: from.edgeId, heading, cost });
  }
  for (let step = queue.pop(); step; step = queue.pop()) {
    if (best && step.cost >= best.cost) break;
    const key = step.edgeId * 2 + (step.heading === 1 ? 0 : 1);
    if (settled.has(key)) continue;
    settled.add(key);
    for (const next of stepsAfter(network, step, limits, toGo)) {
      if (next.edgeId === to.edgeId) best = cheaper(best, arrivalStep(network, next, step, to, limits, toGo));
      queue.push(next);
    }
  }
  return best && toSpans(network, best, from, to);
}

function directStep(from: Anchor, to: Anchor, network: RoadNetwork, limits: PathLimits): Step | undefined {
  if (from.edgeId !== to.edgeId || from.s === to.s) return undefined;
  const heading: Heading = to.s > from.s ? 1 : -1;
  if (limits.mustLeave && limits.mustLeave !== heading) return undefined;
  const factor = costFactorFor(limits)(network.edges[from.edgeId], heading);
  const turnBacks = turnBackCost(heading, limits.leaveHeading) + turnBackCost(heading, limits.arriveHeading);
  return { edgeId: from.edgeId, heading, cost: Math.abs(to.s - from.s) * factor + turnBacks };
}

function stepsAfter(network: RoadNetwork, step: Step, limits: PathLimits, toGo: ToGo): Step[] {
  const costFactor = costFactorFor(limits);
  const edge = network.edges[step.edgeId];
  const nodeId = endOf(edge, step.heading);
  const spent = step.cost - toGo(nodeId);
  const next: Step[] = [];
  for (const edgeId of network.nodes[nodeId].edges) {
    if (limits.closedEdges.has(edgeId)) continue;
    const candidate = network.edges[edgeId];
    for (const heading of [1, -1] as const) {
      const startsHere = (heading === 1 ? candidate.from : candidate.to) === nodeId;
      if (!startsHere) continue;
      const isTurningBack = edgeId === step.edgeId && heading !== step.heading;
      const turning = limits.turnCostM && isTurn(edge, step.heading, candidate, heading) ? limits.turnCostM : 0;
      const cost = spent + candidate.line.length * costFactor(candidate, heading) + turning + (isTurningBack ? TURN_BACK_COST_M : 0);
      next.push({ edgeId, heading, cost: cost + toGo(endOf(candidate, heading)), previous: step });
    }
  }
  return next;
}

function isTurn(edge: RoadEdge, heading: Heading, next: RoadEdge, nextHeading: Heading): boolean {
  const from = edge.line.at(heading === 1 ? edge.line.length : 0);
  const to = next.line.at(nextHeading === 1 ? 0 : next.line.length);
  return (from.dirX * to.dirX + from.dirZ * to.dirZ) * heading * nextHeading < TURN_COSINE;
}

function arrivalStep(network: RoadNetwork, full: Step, previous: Step, to: Anchor, limits: PathLimits, toGo: ToGo): Step {
  const edge = network.edges[to.edgeId];
  const unused = full.heading === 1 ? edge.line.length - to.s : to.s;
  const turnBack = turnBackCost(full.heading, limits.arriveHeading);
  const spent = full.cost - toGo(endOf(edge, full.heading));
  return { ...full, previous, cost: spent - unused * costFactorFor(limits)(edge, full.heading) + turnBack };
}

function endOf({ from, to }: RoadEdge, heading: Heading): number {
  return heading === 1 ? to : from;
}

function toSpans(network: RoadNetwork, last: Step, from: Anchor, to: Anchor): Span[] {
  const steps: Step[] = [];
  for (let step: Step | undefined = last; step; step = step.previous) steps.unshift(step);
  return steps.map(({ edgeId, heading }, i) => {
    const { length } = network.edges[edgeId].line;
    const entry = heading === 1 ? 0 : length;
    const exit = heading === 1 ? length : 0;
    return { edgeId, heading, fromS: i === 0 ? from.s : entry, toS: i === steps.length - 1 ? to.s : exit };
  });
}

function costFactorFor({ dislike, wrongWayHighwayFactor = WRONG_WAY_FACTOR }: PathLimits): (edge: RoadEdge, heading: Heading) => number {
  return (edge, heading) => {
    const against = edge.isHighway ? wrongWayHighwayFactor : WRONG_WAY_FACTOR;
    const wrongWay = edge.isOneway && heading === -1 ? against : 1;
    return wrongWay * (edge.kind === "service" ? SERVICE_FACTOR : 1) * (dislike?.(edge.id) ?? 1);
  };
}

function turnBackCost(heading: Heading, wanted: Heading | undefined): number {
  return wanted !== undefined && wanted !== heading ? TURN_BACK_COST_M : 0;
}

function cheaper(a: Step | undefined, b: Step): Step {
  return a && a.cost <= b.cost ? a : b;
}
