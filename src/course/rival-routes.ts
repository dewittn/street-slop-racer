import settings from "../../config/rivals.json";
import type { RoadNetwork } from "../world/road-network";
import type { Span } from "./path-search";
import { GRID_DEPTH_M, routeAlong, traceLegs } from "./planner";
import type { CourseDraft, Route } from "./types";

const { dislikes, maxDetour } = settings.openRoutes;
const TRUNK_M = GRID_DEPTH_M + 10;

export function planRivalRoutes(network: RoadNetwork, draft: CourseDraft, count: number): Route[] {
  const legs = traceLegs(network, draft);
  const shortest = legs && routeAlong(network, draft, legs).route;
  if (!legs || !shortest) return [];

  const trunk = firstSpans(legs[0].spans, TRUNK_M);
  const routes = [shortest];
  const uses = new Map<number, number>();
  while (routes.length < count) {
    for (const id of routes[routes.length - 1].edgeIds) uses.set(id, (uses.get(id) ?? 0) + 1);
    routes.push(findDetour(network, draft, { trunk, uses, limit: shortest.raceLength * maxDetour }) ?? shortest);
  }
  return routes.slice(0, count).sort((a, b) => b.raceLength - a.raceLength);
}

type Detour = { trunk: Span[]; uses: ReadonlyMap<number, number>; limit: number };

function findDetour(network: RoadNetwork, draft: CourseDraft, { trunk, uses, limit }: Detour): Route | undefined {
  for (const strength of dislikes) {
    const legs = traceLegs(network, draft, { trunk, dislike: (id) => 1 + strength * (uses.get(id) ?? 0) });
    const route = legs && routeAlong(network, draft, legs).route;
    if (route && route.raceLength <= limit) return route;
  }
  return undefined;
}

function firstSpans(spans: readonly Span[], length: number): Span[] {
  const first: Span[] = [];
  let covered = 0;
  for (const span of spans) {
    if (covered >= length) break;
    first.push(span);
    covered += Math.abs(span.toS - span.fromS);
  }
  return first;
}
