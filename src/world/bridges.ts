import { Polyline, segmentsCross } from "../geo/polyline";
import { boxOf } from "../geo/polygon";
import type { Point } from "../geo/projection";
import type { RoadEdge, RoadNetwork } from "./road-network";
import type { Terrain } from "./terrain";

export type Deck = { edge: RoadEdge; line: Polyline; heights: number[]; step: number };

const DECK_STEP_M = 3;
const CLEARANCE_M = 5.2;
const RAMP_GRADE = 0.14;
const STEEPEST_RISE = 0.25;
const EASE_PEAK_SLOPE = 1.5;
const RELAX_ROUNDS = 200;
const MIN_ABOVE_GROUND_M = 0.05;

export function buildDecks(network: RoadNetwork, terrain: Terrain): Deck[] {
  const bridges = network.edges.filter((edge) => edge.isBridge);
  const lifts = new Map(bridges.map((edge) => [edge.id, crossesAnotherRoad(edge, network) ? CLEARANCE_M : 0]));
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
  const ramp = Math.min(edge.line.length / 2, CLEARANCE_M / RAMP_GRADE);
  const highestRise = (ramp * STEEPEST_RISE) / EASE_PEAK_SLOPE;
  const heights = poses.map((pose, i) => {
    const s = i * step;
    const level = start + ((end - start) * s) / edge.line.length;
    const missing = Math.min(highestRise, Math.max(0, terrain.at(pose.x, pose.z) + lift - level));
    const rise = missing * ease(Math.min(s, edge.line.length - s) / ramp);
    return Math.max(level + rise, terrain.at(pose.x, pose.z) + MIN_ABOVE_GROUND_M);
  });
  return { edge, line: edge.line, heights, step };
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

function crossesAnotherRoad(bridge: RoadEdge, network: RoadNetwork): boolean {
  const box = boxOf(bridge.line.points);
  return network.edges.some((edge) => {
    if (edge.id === bridge.id || edge.isBridge || sharesNode(edge, bridge)) return false;
    const other = boxOf(edge.line.points);
    const isApart = other.minX > box.maxX || other.maxX < box.minX || other.minZ > box.maxZ || other.maxZ < box.minZ;
    return !isApart && linesCross(bridge.line.points, edge.line.points);
  });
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
