import { Polyline, segmentsCross } from "../geo/polyline";
import { boxOf } from "../geo/polygon";
import type { Point } from "../geo/projection";
import { RoadIndex } from "./road-index";
import type { RoadEdge, RoadNetwork } from "./road-network";
import type { Terrain } from "./terrain";

export type Deck = { edge: RoadEdge; line: Polyline; heights: number[]; step: number };

type Profile = { start: number; end: number; step: number; length: number; grounds: number[] };

const DECK_STEP_M = 3;
const CLEARANCE_M = 5.2;
const RAMP_GRADE = 0.14;
const RAMP_M = CLEARANCE_M / RAMP_GRADE;
const STEEPEST_RISE = 0.25;
const EASE_PEAK_SLOPE = 1.5;
const RELAX_ROUNDS = 200;
const MIN_ABOVE_GROUND_M = 0.05;

export function rampUpToBridges(network: RoadNetwork): RoadNetwork {
  const ramps = new Set<number>();
  const roads = new RoadIndex(network);
  for (const bridge of network.edges) {
    if (!bridge.isBridge || !crossesAnotherRoad(bridge, roads)) continue;
    for (const nodeId of [bridge.from, bridge.to]) collectRamps(network, bridge, nodeId, ramps);
  }
  const edges = network.edges.map((edge) => (ramps.has(edge.id) ? { ...edge, isBridge: true, isRamp: true } : edge));
  return { ...network, edges };
}

function collectRamps(network: RoadNetwork, bridge: RoadEdge, firstNode: number, ramps: Set<number>): void {
  let nodeId = firstNode;
  let edgeId = bridge.id;
  let missing = RAMP_M - bridge.line.length / 2;
  while (missing > 0) {
    const { edges } = network.nodes[nodeId];
    const nextId = edges.find((id) => id !== edgeId);
    if (edges.length !== 2 || nextId === undefined) return;
    const next = network.edges[nextId];
    if (!next.isBridge) ramps.add(nextId);
    missing -= next.line.length;
    nodeId = next.from === nodeId ? next.to : next.from;
    edgeId = nextId;
  }
}

export function buildDecks(network: RoadNetwork, terrain: Terrain): Deck[] {
  const bridges = network.edges.filter((edge) => edge.isBridge);
  const roads = new RoadIndex(network);
  const lifts = new Map(bridges.map((edge) => [edge.id, crossesAnotherRoad(edge, roads) ? CLEARANCE_M : 0]));
  const nodeHeights = solveNodeHeights(network, bridges, lifts, terrain);
  return bridges.map((edge) => buildDeck(edge, nodeHeights, lifts.get(edge.id) ?? 0, terrain));
}

export function deckHeightAt(deck: Deck, s: number): number {
  const position = Math.min(deck.heights.length - 1, Math.max(0, s / deck.step));
  const index = Math.min(deck.heights.length - 2, Math.floor(position));
  return deck.heights[index] + (deck.heights[index + 1] - deck.heights[index]) * (position - index);
}

function buildDeck(edge: RoadEdge, nodeHeights: Map<number, number>, lift: number, terrain: Terrain): Deck {
  const poses = edge.line.resampled(DECK_STEP_M);
  const step = edge.line.length / (poses.length - 1);
  const start = nodeHeights.get(edge.from) ?? 0;
  const end = nodeHeights.get(edge.to) ?? 0;
  const grounds = poses.map(({ x, z }) => terrain.at(x, z));
  const profile = { start, end, step, length: edge.line.length, grounds };
  const heights = edge.isRamp && lift === 0 ? rampHeights(profile) : bridgeHeights(profile, lift);
  return { edge, line: edge.line, heights, step };
}

function rampHeights({ start, end, step, length, grounds }: Profile): number[] {
  const reach = Math.min(length, RAMP_M);
  const startLift = start - grounds[0];
  const endLift = end - grounds[grounds.length - 1];
  return grounds.map((ground, i) => {
    const s = i * step;
    const lift = startLift * ease(1 - s / reach) + endLift * ease(1 - (length - s) / reach);
    return ground + Math.max(MIN_ABOVE_GROUND_M, lift);
  });
}

function bridgeHeights({ start, end, step, length, grounds }: Profile, lift: number): number[] {
  const ramp = Math.min(length / 2, RAMP_M);
  const levels = grounds.map((_, i) => start + ((end - start) * i * step) / length);
  const missing = (clearance: number) => grounds.map((ground, i) => Math.max(0, ground + clearance - levels[i]));
  const isTooShort = Math.max(...missing(lift)) > (ramp * STEEPEST_RISE) / EASE_PEAK_SLOPE;
  const rises = missing(isTooShort ? 0 : lift);
  return grounds.map((ground, i) => {
    const s = i * step;
    const rise = rises[i] * ease(Math.min(s, length - s) / ramp);
    return Math.max(levels[i] + rise, ground + MIN_ABOVE_GROUND_M);
  });
}

function solveNodeHeights(
  network: RoadNetwork,
  bridges: RoadEdge[],
  lifts: Map<number, number>,
  terrain: Terrain,
): Map<number, number> {
  const heights = new Map<number, number>();
  const floating: { id: number; floor: number }[] = [];
  for (const id of new Set(bridges.flatMap((edge) => [edge.from, edge.to]))) {
    const node = network.nodes[id];
    const ground = terrain.at(node.x, node.z);
    const isFloating = node.edges.every((edgeId) => network.edges[edgeId].isBridge) && (node.edges.length > 1 || node.isBoundary);
    const lift = Math.max(...node.edges.map((edgeId) => lifts.get(edgeId) ?? 0));
    heights.set(id, isFloating ? ground + lift : ground);
    if (isFloating) floating.push({ id, floor: ground + lift });
  }
  for (let round = 0; round < RELAX_ROUNDS; round++) {
    for (const { id, floor } of floating) heights.set(id, Math.max(floor, averageOfNeighbours(network, id, heights)));
  }
  return heights;
}

function averageOfNeighbours(network: RoadNetwork, id: number, heights: Map<number, number>): number {
  let total = 0;
  let weights = 0;
  for (const edgeId of network.nodes[id].edges) {
    const edge = network.edges[edgeId];
    const other = edge.from === id ? edge.to : edge.from;
    const weight = 1 / edge.line.length;
    total += (heights.get(other) ?? 0) * weight;
    weights += weight;
  }
  return total / weights;
}

function crossesAnotherRoad(bridge: RoadEdge, roads: RoadIndex): boolean {
  const { points } = bridge.line;
  return points.slice(1).some((point, i) =>
    [...roads.edgesWithin(boxOf([points[i], point]))].some((edge) => {
      if (edge.id === bridge.id || edge.isBridge || sharesNode(edge, bridge)) return false;
      return linesCross([points[i], point], edge.line.points);
    }),
  );
}

function sharesNode(a: RoadEdge, b: RoadEdge): boolean {
  return a.from === b.from || a.from === b.to || a.to === b.from || a.to === b.to;
}

function linesCross(a: readonly Point[], b: readonly Point[]): boolean {
  for (let i = 0; i < a.length - 1; i++) {
    for (let j = 0; j < b.length - 1; j++) {
      if (segmentsCross(a[i], a[i + 1], b[j], b[j + 1]) !== undefined) return true;
    }
  }
  return false;
}

function ease(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}
