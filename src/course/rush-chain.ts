import race from "../../config/race.json";
import tuning from "../../config/rush.json";
import type { Polyline } from "../geo/polyline";
import type { Point } from "../geo/projection";
import { createRandom, pick, type Random } from "../geo/random";
import type { RoadNetwork } from "../world/road-network";
import { findCorners, type StreetCorner } from "./corners";
import { DistanceField } from "./distance-field";
import { findPath, type Heading, type Span } from "./path-search";
import { findTurns, routeAlong } from "./planner";
import { legSeconds } from "./rush-clock";
import type { Anchor, CourseDraft, Gate, Route, RushLeg, RushPlan, SpeedClass } from "./types";

export type RushOptions = { speed: SpeedClass; closedEdges: ReadonlySet<number>; seed: number; start?: Anchor };
export type RushCourse = { draft: CourseDraft; route: Route; plan: RushPlan };

type Place = { anchor: Anchor; heading?: Heading; facing?: number };
type Stop = { corner: StreetCorner; spans: Span[]; metres: number };

const { chain, corners: cornerRules } = tuning;
const START_SHARE = 0.5;
const MAIN_STREET_RANK = 4;
const GATE_KERB_M = 1;
const SEARCH_BACK_M = 60;
const SEARCH_AHEAD_M = 20;
const TURN_SPREAD_M = 12;

export function planRush(network: RoadNetwork, options: RushOptions): RushCourse | undefined {
  const corners = findCorners(network, options.closedEdges);
  const random = createRandom(options.seed);
  const isUsable = options.start && !options.closedEdges.has(options.start.edgeId);
  const start = isUsable ? options.start : startAnchor(network, corners, options.closedEdges, random);
  if (!start) return undefined;

  const stops = new ChainBuilder(network, corners, options, random).build(start);
  if (stops.length === 0) return undefined;
  const last = stops[stops.length - 1];
  const finish = endOf(network, last.spans).anchor;
  const closedEdges = new Set(options.closedEdges);
  const draft: CourseDraft = { isCircuit: false, isOpen: true, usesStops: true, laps: 1, start, finish, stops: [], closedEdges };
  let endsAt = 0;
  const legs = stops.map(({ spans, metres }) => ({ spans, endsAt: (endsAt += metres) }));
  const { route } = routeAlong(network, draft, legs);
  if (!route) return undefined;
  const gates = [route.gates[0], ...cornerGates(network, route.line, stops)];
  return { draft, route: { ...route, gates, isRush: true }, plan: { seed: options.seed, legs: timeLegs(route.line, gates, stops, options.speed) } };
}

class ChainBuilder {
  readonly #network: RoadNetwork;
  readonly #corners: readonly StreetCorner[];
  readonly #options: RushOptions;
  readonly #random: Random;
  readonly #stops: Stop[] = [];

  constructor(network: RoadNetwork, corners: readonly StreetCorner[], options: RushOptions, random: Random) {
    this.#network = network;
    this.#corners = corners;
    this.#options = options;
    this.#random = random;
  }

  build(start: Anchor): Stop[] {
    let place: Place = { anchor: start };
    while (this.#stops.length < chain.count) {
      const stop = this.#nextStop(place);
      if (!stop) break;
      this.#stops.push(stop);
      place = endOf(this.#network, stop.spans);
    }
    return this.#stops;
  }

  #nextStop({ anchor, heading, facing }: Place): Stop | undefined {
    const wanted = this.#wantedMetres(this.#stops.length);
    const { closedEdges } = this.#options;
    const field = new DistanceField(this.#network, anchor, closedEdges, wanted * chain.searchSlack);
    const ranked = this.#corners.flatMap((corner) => {
      const jitter = this.#random() * chain.costs.jitter;
      const metres = field.from(anchorAt(this.#network, corner.nodeId, closedEdges));
      const isWithinReach = metres > corner.reachM && metres <= wanted * chain.searchSlack;
      return isWithinReach ? [{ corner, cost: Math.abs(metres / wanted - 1) + jitter + this.#dislike(corner, anchor, facing) }] : [];
    });
    for (const { corner } of ranked.sort((a, b) => a.cost - b.cost)) {
      const to = anchorAt(this.#network, corner.nodeId, closedEdges);
      const spans = findPath(this.#network, anchor, to, { closedEdges, leaveHeading: heading })?.filter(({ fromS, toS }) => fromS !== toS);
      if (spans?.length) return { corner, spans, metres: lengthOf(spans) };
    }
    return undefined;
  }

  #wantedMetres(index: number): number {
    const { firstLegM, lastLegM, grownAfter, largestShare } = chain;
    const metres = firstLegM + (lastLegM - firstLegM) * Math.min(1, index / grownAfter);
    return Math.min(metres * race.speedClasses[this.#options.speed].topSpeed, this.#network.half * 2 * largestShare);
  }

  #dislike(corner: StreetCorner, from: Point, facing: number | undefined): number {
    const { behind, recent, minorStreet, sideStreet } = chain.costs;
    const isRecent = this.#stops.slice(-chain.recent).some((stop) => stop.corner === corner);
    const bearing = Math.atan2(corner.x - from.x, from.z - corner.z);
    const isBehind = facing !== undefined && Math.cos(bearing - facing) < Math.cos(chain.behindRad);
    const smallness = Math.max(0, MAIN_STREET_RANK - corner.rank) * minorStreet + (corner.isCrossroads ? 0 : sideStreet);
    return (isRecent ? recent : 0) + (isBehind ? behind : 0) + smallness;
  }
}

function startAnchor(network: RoadNetwork, corners: readonly StreetCorner[], closedEdges: ReadonlySet<number>, random: Random): Anchor | undefined {
  const central = corners.filter(({ x, z }) => Math.max(Math.abs(x), Math.abs(z)) < network.half * START_SHARE);
  const options = central.length > 0 ? central : corners;
  return options.length > 0 ? anchorAt(network, pick(options, random).nodeId, closedEdges) : undefined;
}

function anchorAt(network: RoadNetwork, nodeId: number, closedEdges: ReadonlySet<number>): Anchor {
  const { x, z, edges } = network.nodes[nodeId];
  const open = edges.map((id) => network.edges[id]).filter(({ id }) => !closedEdges.has(id));
  const edge = open.find(({ kind, name }) => name !== "" && !cornerRules.skippedKinds.includes(kind)) ?? open[0];
  return { x, z, edgeId: edge.id, s: edge.from === nodeId ? 0 : edge.line.length };
}

function endOf(network: RoadNetwork, spans: readonly Span[]): Place & { heading: Heading } {
  const { edgeId, toS: s, heading } = spans[spans.length - 1];
  const { x, z, dirX, dirZ } = network.edges[edgeId].line.at(s);
  return { anchor: { x, z, edgeId, s }, heading, facing: Math.atan2(dirX * heading, -dirZ * heading) };
}

function cornerGates(network: RoadNetwork, line: Polyline, stops: readonly Stop[]): Gate[] {
  let s = 0;
  return stops.map(({ corner, spans, metres }) => {
    const { anchor } = endOf(network, spans);
    s = line.nearest(anchor, s + metres - SEARCH_BACK_M, s + metres + SEARCH_AHEAD_M).s;
    const { dirX, dirZ } = line.at(s);
    const { x, z, streets, reachM } = corner;
    const halfWidth = network.edges[anchor.edgeId].halfWidth + GATE_KERB_M;
    return { x, z, s, dirX, dirZ, halfWidth, kind: "checkpoint", edgeId: anchor.edgeId, corner: { streets, reachM } };
  });
}

function timeLegs(line: Polyline, gates: readonly Gate[], stops: readonly Stop[], speed: SpeedClass): RushLeg[] {
  const turns = findTurns(line, false);
  return stops.map(({ metres }, i) => {
    const leg = { metres, turns: turns.filter(({ s }) => s > gates[i].s - TURN_SPREAD_M && s <= gates[i + 1].s - TURN_SPREAD_M).length };
    return { ...leg, seconds: legSeconds(leg, i, speed) };
  });
}

function lengthOf(spans: readonly Span[]): number {
  return spans.reduce((total, { fromS, toS }) => total + Math.abs(toS - fromS), 0);
}
