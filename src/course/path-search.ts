import type { RoadEdge, RoadNetwork } from "../world/road-network";
import type { Anchor } from "./types";

export type Heading = 1 | -1;
export type Span = { edgeId: number; fromS: number; toS: number; heading: Heading };

const WRONG_WAY_FACTOR = 1.4;
const SERVICE_FACTOR = 1.6;
const TURN_BACK_COST_M = 600;

type Step = { edgeId: number; heading: Heading; cost: number; previous?: Step };

export type PathLimits = { closedEdges: ReadonlySet<number>; leaveHeading?: Heading; arriveHeading?: Heading };

export function findPath(network: RoadNetwork, from: Anchor, to: Anchor, limits: PathLimits): Span[] | undefined {
  const { closedEdges, leaveHeading } = limits;
  if (closedEdges.has(from.edgeId) || closedEdges.has(to.edgeId)) return undefined;
  const queue = new StepQueue();
  const settled = new Set<number>();
  let best = directStep(from, to, network, limits);
  for (const heading of [1, -1] as const) {
    const edge = network.edges[from.edgeId];
    const remaining = heading === 1 ? edge.line.length - from.s : from.s;
    const cost = remaining * costFactor(edge, heading) + turnBackCost(heading, leaveHeading);
    queue.push({ edgeId: from.edgeId, heading, cost });
  }
  for (let step = queue.pop(); step; step = queue.pop()) {
    if (best && step.cost >= best.cost) break;
    const key = step.edgeId * 2 + (step.heading === 1 ? 0 : 1);
    if (settled.has(key)) continue;
    settled.add(key);
    for (const next of stepsAfter(network, step, closedEdges)) {
      if (next.edgeId === to.edgeId) best = cheaper(best, arrivalStep(network, next, step, to, limits));
      queue.push(next);
    }
  }
  return best && toSpans(network, best, from, to);
}

function directStep(from: Anchor, to: Anchor, network: RoadNetwork, limits: PathLimits): Step | undefined {
  if (from.edgeId !== to.edgeId || from.s === to.s) return undefined;
  const heading: Heading = to.s > from.s ? 1 : -1;
  const factor = costFactor(network.edges[from.edgeId], heading);
  const turnBacks = turnBackCost(heading, limits.leaveHeading) + turnBackCost(heading, limits.arriveHeading);
  return { edgeId: from.edgeId, heading, cost: Math.abs(to.s - from.s) * factor + turnBacks };
}

function stepsAfter(network: RoadNetwork, step: Step, closedEdges: ReadonlySet<number>): Step[] {
  const edge = network.edges[step.edgeId];
  const nodeId = step.heading === 1 ? edge.to : edge.from;
  const next: Step[] = [];
  for (const edgeId of network.nodes[nodeId].edges) {
    if (closedEdges.has(edgeId)) continue;
    const candidate = network.edges[edgeId];
    for (const heading of [1, -1] as const) {
      const startsHere = (heading === 1 ? candidate.from : candidate.to) === nodeId;
      if (!startsHere) continue;
      const isTurningBack = edgeId === step.edgeId && heading !== step.heading;
      const cost = step.cost + candidate.line.length * costFactor(candidate, heading) + (isTurningBack ? TURN_BACK_COST_M : 0);
      next.push({ edgeId, heading, cost, previous: step });
    }
  }
  return next;
}

function arrivalStep(network: RoadNetwork, full: Step, previous: Step, to: Anchor, limits: PathLimits): Step {
  const edge = network.edges[to.edgeId];
  const unused = full.heading === 1 ? edge.line.length - to.s : to.s;
  const turnBack = turnBackCost(full.heading, limits.arriveHeading);
  return { ...full, previous, cost: full.cost - unused * costFactor(edge, full.heading) + turnBack };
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

function costFactor(edge: RoadEdge, heading: Heading): number {
  const wrongWay = edge.isOneway && heading === -1 ? WRONG_WAY_FACTOR : 1;
  return wrongWay * (edge.kind === "service" ? SERVICE_FACTOR : 1);
}

function turnBackCost(heading: Heading, wanted: Heading | undefined): number {
  return wanted !== undefined && wanted !== heading ? TURN_BACK_COST_M : 0;
}

function cheaper(a: Step | undefined, b: Step): Step {
  return a && a.cost <= b.cost ? a : b;
}

class StepQueue {
  readonly #heap: Step[] = [];

  push(step: Step): void {
    const heap = this.#heap;
    let index = heap.length;
    heap.push(step);
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (heap[parent].cost <= step.cost) break;
      heap[index] = heap[parent];
      index = parent;
    }
    heap[index] = step;
  }

  pop(): Step | undefined {
    const heap = this.#heap;
    const top = heap[0];
    const last = heap.pop();
    if (!last || heap.length === 0) return top;
    let index = 0;
    for (;;) {
      let child = index * 2 + 1;
      if (child >= heap.length) break;
      if (child + 1 < heap.length && heap[child + 1].cost < heap[child].cost) child++;
      if (heap[child].cost >= last.cost) break;
      heap[index] = heap[child];
      index = child;
    }
    heap[index] = last;
    return top;
  }
}
