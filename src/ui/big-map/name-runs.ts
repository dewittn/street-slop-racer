import settings from "../../../config/big-map.json";
import { boxOf, type Box } from "../../geo/polygon";
import { Polyline } from "../../geo/polyline";
import type { Point } from "../../geo/projection";
import { simplified } from "../../geo/simplify";
import type { RoadEdge, RoadNetwork } from "../../world/road-network";
import { shortenStreet } from "../../world/shorten-street";
import { classOf, type StreetClass } from "./street-sheet";

export type NameRun = { name: string; text: string; line: Polyline; box: Box; street: StreetClass };
type Chain = { edges: RoadEdge[]; points: Point[] };

const { simplifyM, straightOn } = settings.names;
const STRENGTH: readonly StreetClass[] = ["highway", "main", "middle", "side", "lane"];

export function joinNamedStreets(network: RoadNetwork): NameRun[] {
  const unused = new Set(network.edges.filter(({ name }) => name !== "").map(({ id }) => id));
  const runs: NameRun[] = [];
  for (const id of unused) {
    unused.delete(id);
    const edge = network.edges[id];
    const chain = { edges: [edge], points: [...edge.line.points] };
    extend(network, chain, edge.to, unused);
    chain.points.reverse();
    extend(network, chain, edge.from, unused);
    runs.push(runOf(chain));
  }
  return runs.sort((a, b) => STRENGTH.indexOf(a.street) - STRENGTH.indexOf(b.street) || b.line.length - a.line.length);
}

function extend(network: RoadNetwork, chain: Chain, from: number, unused: Set<number>): void {
  const [{ name }] = chain.edges;
  let nodeId = from;
  for (;;) {
    const next = straightest(network, chain.points, nodeId, (id) => unused.has(id) && network.edges[id].name === name);
    if (!next) return;
    unused.delete(next.edge.id);
    chain.edges.push(next.edge);
    chain.points.push(...next.points.slice(1));
    nodeId = next.edge.from === nodeId ? next.edge.to : next.edge.from;
  }
}

function straightest(network: RoadNetwork, points: readonly Point[], nodeId: number, accepts: (id: number) => boolean) {
  const [before, end] = points.slice(-2);
  let best: { edge: RoadEdge; points: readonly Point[] } | undefined;
  let bestFit = straightOn;
  for (const id of network.nodes[nodeId].edges) {
    if (!accepts(id)) continue;
    const edge = network.edges[id];
    const onward = edge.from === nodeId ? edge.line.points : [...edge.line.points].reverse();
    const fit = cosineBetween(before, end, onward[0], onward[1]);
    if (fit <= bestFit) continue;
    best = { edge, points: onward };
    bestFit = fit;
  }
  return best;
}

function cosineBetween(a: Point, b: Point, c: Point, d: Point): number {
  const [firstX, firstZ, nextX, nextZ] = [b.x - a.x, b.z - a.z, d.x - c.x, d.z - c.z];
  return (firstX * nextX + firstZ * nextZ) / (Math.hypot(firstX, firstZ) * Math.hypot(nextX, nextZ) || 1);
}

function runOf({ edges, points }: Chain): NameRun {
  const classes = new Set(edges.map(classOf));
  const line = new Polyline(simplified(points, simplifyM));
  const { name } = edges[0];
  return { name, text: shortenStreet(name), line, box: boxOf(line.points), street: STRENGTH.find((street) => classes.has(street))! };
}
