import settings from "../../config/traffic.json";
import type { Pose } from "../geo/polyline";
import type { Point } from "../geo/projection";
import { pick, type Random } from "../geo/random";
import type { City } from "../world/city";
import type { RoadEdge } from "../world/road-network";
import { RoadLocator } from "./road-locator";
import { CAR_LENGTH_M, NOSE_M, TrafficDriver } from "./traffic-driver";
import type { TrafficFlow } from "./traffic-flow";
import type { Lane, LaneMap, Leg } from "./traffic-lanes";
import type { LaneQueues } from "./traffic-queues";
import type { TrafficKind } from "./types";

export type Viewer = Point & { heading: number };
type Span = { from: number; to: number };
type Stretch = { edge: RoadEdge; span: Span };
type Spot = { s: number; pace: number; room: number };
type Moment = { viewers: readonly Viewer[]; racers: readonly Point[]; time: number; isStart: boolean };
type Parts = { city: City; lanes: LaneMap; flow: TrafficFlow; queues: LaneQueues; random: Random };

const SAMPLE_M = 20;
const LINE_GAP_M = 2.3;
const SAME_GROUND_M = 2.2;
const BLIND_SPOT_COSINE = 0.4;
const BESIDE_WRECK_M = NOSE_M + 1;
const QUEUE_GAPS_M = [2, 3.4];
const { reach, startClearanceM, racerClearanceM, standstillGapM, headwaySeconds, comfortBraking } = settings;
const PLACE_M = CAR_LENGTH_M + standstillGapM;

export class TrafficSupply {
  readonly cars: TrafficDriver[];
  readonly #parts: Parts;
  readonly #locator: RoadLocator;
  readonly #filled = new Map<RoadEdge, Span>();
  readonly #nextGaps = new Map<Lane, number>();
  #nextId = 0;
  #share = 1;
  #driving = 0;

  constructor(cars: TrafficDriver[], parts: Parts) {
    this.cars = cars;
    this.#parts = parts;
    this.#locator = new RoadLocator(parts.city);
  }

  refresh(moment: Moment): void {
    const { viewers } = moment;
    this.#forgetFarRoads(viewers);
    this.#driving = this.cars.filter(({ isWrecked, isHeldUp }) => !isWrecked && !isHeldUp).length;
    const { city, lanes, flow } = this.#parts;
    const fresh: Stretch[] = [];
    const nearby = new Set(viewers.flatMap((viewer) => [...city.roads.edgesNear(viewer, reach.aheadM)]));
    for (const edge of nearby) {
      if (!lanes.isOpen(edge) || lanes.leadsNowhere(edge)) continue;
      const span = spanWithin(edge, viewers, 0);
      if (span) this.#extend(edge, span, fresh);
    }
    const wanted = this.#carsWanted();
    this.#share = Math.min(1, flow.maxCars / wanted);
    for (const stretch of fresh) this.#fill(stretch, moment);
    if (this.#driving > wanted) return;
    for (const [edge, span] of this.#filled) this.#feed(edge, span, moment);
  }

  takeId(): number {
    return this.#nextId++;
  }

  #carsWanted(): number {
    let wanted = 0;
    for (const [edge, { from, to }] of this.#filled) {
      wanted += ((to - from) / 1000) * (edge.lanesForward + edge.lanesBackward) * this.#parts.flow.carsPerLaneKm(edge);
    }
    return wanted;
  }

  #forgetFarRoads(viewers: readonly Viewer[]): void {
    for (const [edge, span] of this.#filled) {
      const kept = spanWithin(edge, viewers, reach.keepM);
      const from = kept ? Math.max(span.from, kept.from) : 0;
      const to = kept ? Math.min(span.to, kept.to) : 0;
      if (from >= to) this.#filled.delete(edge);
      else this.#filled.set(edge, { from, to });
    }
  }

  #extend(edge: RoadEdge, wanted: Span, fresh: Stretch[]): void {
    const known = this.#filled.get(edge);
    if (!known) {
      this.#filled.set(edge, wanted);
      fresh.push({ edge, span: wanted });
      return;
    }
    if (wanted.from >= known.from && wanted.to <= known.to) return;
    this.#filled.set(edge, { from: Math.min(wanted.from, known.from), to: Math.max(wanted.to, known.to) });
    if (wanted.from < known.from) fresh.push({ edge, span: { from: wanted.from, to: known.from } });
    if (wanted.to > known.to) fresh.push({ edge, span: { from: known.to, to: wanted.to } });
  }

  #fill({ edge, span }: Stretch, moment: Moment): void {
    for (const lane of this.#parts.lanes.lanesOf(edge)) if (lane.hasWaitingRoom) this.#fillLane(lane, spanOnLane(lane, span), moment);
  }

  #spacingAt(lane: Lane, pace: number): number {
    const { flow, random } = this.#parts;
    return flow.spacingAt(lane, pace, random) / this.#share;
  }

  #fillLane(lane: Lane, { from, to }: Span, moment: Moment): void {
    if (to <= from) return;
    const { flow, random } = this.#parts;
    const { jam } = lane;
    const isJammed = jam !== undefined && jam.from > from && jam.from < to;
    if (isJammed) this.#lineUp(lane, { from, to: jam.from }, flow.backedUpAt(lane, moment.time - jam.since, random), moment);
    this.#lineUp(lane, { from: isJammed ? jam.to : from, to }, to >= lane.length ? flow.waitingAt(lane, moment.time, random) : 0, moment);
  }

  #lineUp(lane: Lane, { from, to }: Span, queue: number, moment: Moment): void {
    const { flow, random } = this.#parts;
    let waiting = queue;
    let s = waiting > 0 ? to - NOSE_M - LINE_GAP_M : to - random() * this.#spacingAt(lane, flow.paceAt(lane, lane.line.at(to), moment.time));
    while (s > from) {
      const pace = waiting > 0 ? 0 : flow.paceAt(lane, lane.line.at(s), moment.time);
      this.#place(lane, { s, pace, room: PLACE_M }, moment);
      s -= waiting > 1 ? CAR_LENGTH_M + QUEUE_GAPS_M[0] + (QUEUE_GAPS_M[1] - QUEUE_GAPS_M[0]) * random() : this.#spacingAt(lane, pace);
      waiting--;
    }
  }

  #feed(edge: RoadEdge, span: Span, moment: Moment): void {
    for (const lane of this.#parts.lanes.lanesOf(edge)) {
      const isRimInside = lane.heading === 1 ? span.from > 0 : span.to < edge.line.length;
      if (!isRimInside && !this.#startsAtRim(lane)) continue;
      const { from } = spanOnLane(lane, span);
      this.#feedLane(lane, isRimInside ? from : 0, moment);
    }
  }

  #feedLane(lane: Lane, s: number, moment: Moment): void {
    const { flow } = this.#parts;
    const at = lane.line.at(s);
    if (moment.viewers.some((viewer) => isInPlainSight(at, viewer))) return;
    const pace = flow.paceAt(lane, at, moment.time);
    const wanted = this.#nextGaps.get(lane) ?? this.#spacingAt(lane, pace);
    this.#nextGaps.set(lane, wanted);
    if (this.#place(lane, { s, pace, room: wanted }, moment)) this.#nextGaps.delete(lane);
  }

  #startsAtRim(lane: Lane): boolean {
    const { lanes } = this.#parts;
    return !lanes.openEdgesAt(lane.startNode).some((edge) => {
      if (edge === lane.edge) return false;
      const span = this.#filled.get(edge);
      const isAtEnd = edge.to === lane.startNode;
      return span !== undefined && (isAtEnd ? span.to >= edge.line.length : span.from <= 0 && !edge.isOneway);
    });
  }

  #place(lane: Lane, spot: Spot, { viewers, racers, isStart }: Moment): boolean {
    const { lanes, flow, random } = this.#parts;
    const { s, pace } = spot;
    const at = lane.line.at(s);
    if (this.#driving >= flow.maxCars || !isReachable(lane, s) || (isStart && viewers.some((viewer) => gapTo(at, viewer) < startClearanceM))) return false;
    if (racers.some((racer) => gapTo(at, racer) < racerClearanceM)) return false;
    const behind = lane.cars.find((car) => car.s < s);
    if (behind && s - behind.s < PLACE_M) return false;
    const leg = lanes.chooseLeg(lane, random);
    if (!leg || (lanes.isShared({ leg, s, toStopLine: 0 }) && this.cars.some((car) => isOnTop(car, at)))) return false;
    const ahead = lane.cars.findLast((car) => car.s >= s) ?? leg.next?.last;
    const room = ahead ? ahead.s - s + (ahead.leg.lane === lane ? 0 : leg.track.length) : Infinity;
    if (room < spot.room) return false;
    const stopping = Math.sqrt(2 * comfortBraking * Math.max(0, leg.stopS - s - PLACE_M));
    const following = (room - PLACE_M) / headwaySeconds + (ahead?.speed ?? 0) * 0.5;
    const lean = flow.leanAt(lane);
    this.#addCar({ leg, s, lean }, Math.max(0, Math.min(pace, following, lanes.ruleAt(lane.endNode) === "free" ? pace : stopping)));
    return true;
  }

  #addCar({ leg, s, lean }: { leg: Leg; s: number; lean: number }, speed: number): void {
    const { city, lanes, queues, random } = this.#parts;
    const { lane } = leg;
    const kind = pickKind(random);
    const spec = settings.kinds[kind];
    const paint = "paint" in spec ? spec.paint : pick(settings.paints, random);
    const chainage = lane.heading === 1 ? lane.startsAt + s : lane.edge.line.length - lane.startsAt - s;
    const y = this.#locator.heightOn(lane.edge, chainage);
    const car = TrafficDriver.onLane({ id: this.takeId(), kind, paint }, { leg, s, speed, lean, y }, city.ground);
    car.plan = lanes.planAfter(leg, [], random);
    this.cars.push(car);
    this.#driving++;
    queues.join(car);
  }
}

export function isInView(viewer: Viewer, point: Point): boolean {
  return aheadCosine(point, viewer, gapTo(point, viewer)) > BLIND_SPOT_COSINE;
}

export function isWithinReach(point: Point, viewers: readonly Viewer[], extraM: number): boolean {
  return viewers.some((viewer) => isReachedBy(viewer, point, extraM));
}

function isReachable({ jam, roadblocks, edge, heading }: Lane, s: number): boolean {
  const isOnlyLane = (heading === 1 ? edge.lanesForward : edge.lanesBackward) === 1;
  if (isOnlyLane && jam && s > jam.from) return false;
  return roadblocks.every(({ from, to }) => s + BESIDE_WRECK_M < from || s - BESIDE_WRECK_M > to);
}

function isReachedBy(viewer: Viewer, point: Point, extraM: number): boolean {
  const gap = gapTo(point, viewer);
  if (gap <= reach.aroundM + extraM) return true;
  if (gap > reach.aheadM + extraM) return false;
  return gap <= reach.aroundM + (reach.aheadM - reach.aroundM) * aheadShare(point, viewer, gap) + extraM;
}

function isOnTop(car: TrafficDriver, at: Pose): boolean {
  const [dx, dz] = [car.x - at.x, car.z - at.z];
  return Math.abs(dx * at.dirX + dz * at.dirZ) < PLACE_M && Math.abs(dz * at.dirX - dx * at.dirZ) < SAME_GROUND_M;
}

function isInPlainSight(point: Point, viewer: Viewer): boolean {
  const gap = gapTo(point, viewer);
  return gap < reach.unseenFromM && aheadCosine(point, viewer, gap) > reach.to;
}

function aheadShare(point: Point, viewer: Viewer, gap: number): number {
  const t = Math.min(1, Math.max(0, (aheadCosine(point, viewer, gap) - reach.from) / (reach.to - reach.from)));
  return t * t * (3 - 2 * t);
}

function aheadCosine({ x, z }: Point, viewer: Viewer, gap: number): number {
  return ((x - viewer.x) * Math.sin(viewer.heading) - (z - viewer.z) * Math.cos(viewer.heading)) / (gap || 1);
}

function gapTo(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function spanWithin({ line }: RoadEdge, viewers: readonly Viewer[], extraM: number): Span | undefined {
  const count = Math.max(1, Math.ceil(line.length / SAMPLE_M));
  let span: Span | undefined;
  for (let i = 0; i <= count; i++) {
    const s = i === count ? line.length : (line.length * i) / count;
    if (!isWithinReach(line.at(s), viewers, extraM)) continue;
    span = { from: span?.from ?? s, to: s };
  }
  return span && span.from === span.to ? undefined : span;
}

function spanOnLane({ heading, startsAt, length, edge }: Lane, { from, to }: Span): Span {
  const [near, far] = heading === 1 ? [from, to] : [edge.line.length - to, edge.line.length - from];
  return { from: Math.max(0, near - startsAt), to: Math.min(length, far - startsAt) };
}

function pickKind(random: Random): TrafficKind {
  let roll = random();
  for (const [kind, { share }] of Object.entries(settings.kinds)) {
    roll -= share;
    if (roll <= 0) return kind as TrafficKind;
  }
  return "sedan";
}
