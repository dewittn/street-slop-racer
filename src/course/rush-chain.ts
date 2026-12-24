import race from "../../config/race.json";
import tuning from "../../config/rush.json";
import type { Polyline } from "../geo/polyline";
import { createRandom, pick, type Random } from "../geo/random";
import type { RoadNetwork } from "../world/road-network";
import { findCorners, type StreetCorner } from "./corners";
import { DistanceField } from "./distance-field";
import { findPath, type Span } from "./path-search";
import { findTurns, routeAlong } from "./planner";
import { legSeconds, type RushPace } from "./rush-clock";
import { bearingTo, bendCost, bendTowards, deadEndCost, goesStraightOn, straightRun, type Way } from "./rush-flow";
import type { Anchor, CourseDraft, Gate, Heading, Route, RushLeg, RushPlan } from "./types";

export type RushOptions = RushPace & { closedEdges: ReadonlySet<number>; seed: number; start?: Anchor; startHeading?: Heading };
export type RushCourse = { draft: CourseDraft; route: Route; plan: RushPlan };

type Place = { anchor: Anchor; mustLeave?: Heading; heading?: Heading; way?: Way };
type Option = { corner: StreetCorner; cost: number };
type Stop = { corner: StreetCorner; spans: Span[]; metres: number };

const { chain, flow, corners: cornerRules } = tuning;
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
  return { draft, route: { ...route, gates, isRush: true }, plan: { seed: options.seed, legs: timeLegs(route.line, gates, stops, options) } };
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
    const isChosen = start === this.#options.start;
    let place: Place = { anchor: start, mustLeave: isChosen ? this.#options.startHeading : undefined };
    while (this.#stops.length < chain.count) {
      const stop = this.#nextStop(place);
      if (!stop) break;
      this.#stops.push(stop);
      const { anchor, heading, facing } = endOf(this.#network, stop.spans);
      place = { anchor, heading, way: { facing, trend: bearingTo(place.anchor, anchor) } };
    }
    return this.#stops;
  }

  #nextStop(place: Place): Stop | undefined {
    const wanted = this.#wantedMetres(this.#stops.length);
    const later = this.#wantedMetres(this.#stops.length + 1);
    const best = this.#rank(place, wanted)
      .slice(0, flow.shortlist)
      .map(({ corner, cost }) => ({ corner, cost: cost + deadEndCost(corner, bearingTo(place.anchor, corner), this.#corners, later) }))
      .sort(cheapestFirst)
      .slice(0, flow.pathsTried)
      .flatMap((option) => this.#drive(place, option));
    return best.sort(cheapestFirst)[0]?.stop;
  }

  #rank({ anchor, way }: Place, wanted: number): Option[] {
    const { closedEdges } = this.#options;
    const field = new DistanceField(this.#network, anchor, closedEdges, wanted * chain.searchSlack);
    const options = this.#corners.flatMap((corner) => {
      const jitter = this.#random() * chain.costs.jitter;
      const metres = field.from(anchorAt(this.#network, corner.nodeId, closedEdges));
      if (metres <= corner.reachM || metres > wanted * chain.searchSlack) return [];
      const bend = way ? bendCost(bendTowards(anchor, corner, way)) : 0;
      return [{ corner, cost: Math.abs(metres / wanted - 1) + jitter + bend + this.#dislike(corner) }];
    });
    return options.sort(cheapestFirst);
  }

  #drive({ anchor, mustLeave, heading, way }: Place, { corner, cost }: Option): { stop: Stop; cost: number }[] {
    const { closedEdges, speed } = this.#options;
    const to = anchorAt(this.#network, corner.nodeId, closedEdges);
    const spans = findPath(this.#network, anchor, to, { closedEdges, mustLeave, leaveHeading: heading, turnCostM: flow.turnCostM })?.filter(({ fromS, toS }) => fromS !== toS);
    if (!spans?.length) return [];
    const wantedRun = flow.straightM * race.speedClasses[speed].topSpeed;
    const run = way ? straightRun(this.#network, spans, way.facing) : wantedRun;
    const turnAtOnce = Math.max(0, 1 - run / wantedRun) * flow.costs.turnAtOnce;
    const noWayOn = goesStraightOn(this.#network, spans[spans.length - 1], closedEdges) ? 0 : flow.costs.noWayOn;
    return [{ stop: { corner, spans, metres: lengthOf(spans) }, cost: cost + turnAtOnce + noWayOn }];
  }

  #wantedMetres(index: number): number {
    const { firstLegM, lastLegM, grownAfter, largestShare } = chain;
    const metres = firstLegM + (lastLegM - firstLegM) * Math.min(1, index / grownAfter);
    return Math.min(metres * race.speedClasses[this.#options.speed].topSpeed, this.#network.half * 2 * largestShare);
  }

  #dislike(corner: StreetCorner): number {
    const { recent, minorStreet, sideStreet } = chain.costs;
    const isRecent = this.#stops.slice(-chain.recent).some((stop) => stop.corner === corner);
    return (isRecent ? recent : 0) + Math.max(0, MAIN_STREET_RANK - corner.rank) * minorStreet + (corner.isCrossroads ? 0 : sideStreet);
  }
}

function cheapestFirst(a: { cost: number }, b: { cost: number }): number {
  return a.cost - b.cost;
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

function endOf(network: RoadNetwork, spans: readonly Span[]): { anchor: Anchor; heading: Heading; facing: number } {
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

function timeLegs(line: Polyline, gates: readonly Gate[], stops: readonly Stop[], pace: RushPace): RushLeg[] {
  const turns = findTurns(line, false);
  return stops.map(({ metres }, i) => {
    const leg = { metres, turns: turns.filter(({ s }) => s > gates[i].s - TURN_SPREAD_M && s <= gates[i + 1].s - TURN_SPREAD_M).length };
    return { ...leg, seconds: legSeconds(leg, i, pace) };
  });
}

function lengthOf(spans: readonly Span[]): number {
  return spans.reduce((total, { fromS, toS }) => total + Math.abs(toS - fromS), 0);
}
