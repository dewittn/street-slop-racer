import { distance } from "../geo/polyline";
import type { Point } from "../geo/projection";
import { SpatialGrid } from "../geo/spatial-grid";
import type { RoadNetwork, RoadNode } from "./road-network";

export type SignalColour = "green" | "yellow" | "red";
export type SignalPhase = 0 | 1;
export type SignalJunction = { nodeId: number; axisX: number; axisZ: number; offset: number };
export type SignalPlan = { junctions: Map<number, SignalJunction> };

const GREEN_S = 9;
const YELLOW_S = 2;
const ALL_RED_S = 1.2;
const PHASE_S = GREEN_S + YELLOW_S + ALL_RED_S;
const CYCLE_S = PHASE_S * 2;
const SNAP_M = 32;
const OFFSET_BLOCK_M = 90;
const OFFSET_PER_BLOCK_S = 4;

export function planSignals(network: RoadNetwork): SignalPlan {
  const junctions = new Map<number, SignalJunction>();
  const nodes = new SpatialGrid<RoadNode>(SNAP_M);
  for (const node of network.nodes) {
    if (node.edges.length >= 3) nodes.insert(node, { minX: node.x, maxX: node.x, minZ: node.z, maxZ: node.z });
  }
  for (const signal of network.signals) {
    const node = nearestTo(signal, nodes);
    if (!node || junctions.has(node.id)) continue;
    const mainEdge = node.edges.map((id) => network.edges[id]).sort((a, b) => b.rank - a.rank)[0];
    const { dirX, dirZ } = mainEdge.line.at(mainEdge.from === node.id ? 0 : mainEdge.line.length);
    const block = Math.round((node.x + node.z) / OFFSET_BLOCK_M);
    const offset = (((block * OFFSET_PER_BLOCK_S) % CYCLE_S) + CYCLE_S) % CYCLE_S;
    junctions.set(node.id, { nodeId: node.id, axisX: dirX, axisZ: dirZ, offset });
  }
  return { junctions };
}

function nearestTo(signal: Point, nodes: SpatialGrid<RoadNode>): RoadNode | undefined {
  const near = [...nodes.near(signal.x, signal.z, SNAP_M)].map((node) => ({ node, gap: distance(node, signal) }));
  return near.filter(({ gap }) => gap <= SNAP_M).sort((a, b) => a.gap - b.gap)[0]?.node;
}

export function phaseFor(junction: SignalJunction, dirX: number, dirZ: number): SignalPhase {
  return Math.abs(dirX * junction.axisX + dirZ * junction.axisZ) > Math.SQRT1_2 ? 0 : 1;
}

export function signalColour(junction: SignalJunction, phase: SignalPhase, time: number): SignalColour {
  const elapsed = (time + junction.offset + (phase === 1 ? PHASE_S : 0)) % CYCLE_S;
  if (elapsed < GREEN_S) return "green";
  return elapsed < GREEN_S + YELLOW_S ? "yellow" : "red";
}
