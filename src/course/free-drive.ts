import race from "../../config/race.json";
import text from "../../config/text/map.json";
import type { RoadEdge, RoadNetwork } from "../world/road-network";
import { startStreet } from "./start-street";
import type { Anchor, CourseDraft, RaceRequest, RoutePlan, RunChoice } from "./types";

const { skippedKinds, distanceWeight, leastReachShare } = race.freeDrive;

export function planFreeDrive(network: RoadNetwork, draft: Pick<CourseDraft, "start" | "startHeading" | "closedEdges">, gridM = 0): RoutePlan {
  const { start, startHeading, closedEdges } = draft;
  const place = start ?? mainStreetSpot(network, closedEdges);
  if (!place || closedEdges.has(place.edgeId)) return { problem: "no-path" };
  const edge = network.edges[place.edgeId];
  const isForward = startHeading ? startHeading === 1 : hasMoreRoadForward(network, edge, place.s);
  const { line, startS, edgeIds } = startStreet(network, { edge, s: place.s, isForward }, { closedEdges, gridM });
  const gate = { ...line.at(startS), s: startS, kind: "start" as const, edgeId: edge.id, halfWidth: edge.halfWidth };
  const lengths = { startS, lapLength: line.length, raceLength: line.length };
  return { route: { line, isCircuit: false, isOpen: true, isFree: true, laps: 1, ...lengths, gates: [gate], turns: [], edgeIds } };
}

export function requestFreeDrive({ area, network, setup, closedEdges, start, startHeading }: RunChoice, gridM = 0): RaceRequest | undefined {
  const draft: CourseDraft = {
    isCircuit: false, isOpen: true, isFree: true, usesStops: false, laps: 1, start, startHeading, stops: [], closedEdges: new Set(closedEdges),
  };
  const { route } = planFreeDrive(network, draft, gridM);
  return route && { area, network, draft, route, rules: "open", setup: { ...setup, rivals: 0 }, courseName: text.games.free.name };
}

function mainStreetSpot(network: RoadNetwork, closedEdges: ReadonlySet<number>): Anchor | undefined {
  const open = network.edges.filter(({ id }) => !closedEdges.has(id));
  const streets = open.filter(isStreet);
  const worth = new Map((streets.length > 0 ? streets : open).map((edge) => [edge, worthOf(edge, network.half)]));
  const ranked = [...worth.keys()].sort((a, b) => worth.get(b)! - worth.get(a)!);
  const edge = ranked.find((candidate) => reachShare(network, candidate, closedEdges) > leastReachShare) ?? ranked[0];
  if (!edge) return undefined;
  const s = edge.line.length / 2;
  const { x, z } = edge.line.at(s);
  return { x, z, edgeId: edge.id, s };
}

function isStreet({ name, kind, isBridge, isRamp }: RoadEdge): boolean {
  return name !== "" && !isBridge && !isRamp && !skippedKinds.includes(kind);
}

function worthOf({ line, rank }: RoadEdge, half: number): number {
  const { x, z } = line.at(line.length / 2);
  return rank - (Math.hypot(x, z) / half) * distanceWeight;
}

function reachShare(network: RoadNetwork, from: RoadEdge, closedEdges: ReadonlySet<number>): number {
  return nodesReachedFrom(network, from, closedEdges).size / network.nodes.length;
}

export function nodesReachedFrom({ nodes, edges }: RoadNetwork, from: RoadEdge, closedEdges: ReadonlySet<number>): Set<number> {
  const reached = new Set([from.from]);
  for (const nodeId of reached) {
    for (const id of nodes[nodeId].edges) if (!closedEdges.has(id)) reached.add(edges[id].from).add(edges[id].to);
  }
  return reached;
}

function hasMoreRoadForward({ nodes }: RoadNetwork, { from, to, line, isOneway }: RoadEdge, s: number): boolean {
  if (isOneway) return true;
  const [canGoBack, canGoOn] = [from, to].map((id) => nodes[id].edges.length > 1);
  return canGoOn === canGoBack ? s <= line.length / 2 : canGoOn;
}
