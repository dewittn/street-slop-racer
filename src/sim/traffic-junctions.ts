import settings from "../../config/traffic.json";
import { distance, segmentsCross } from "../geo/polyline";
import type { Random } from "../geo/random";
import { CAR_LENGTH_M, type TrafficDriver } from "./traffic-driver";
import type { TrafficFlow } from "./traffic-flow";
import type { LaneMap, Leg } from "./traffic-lanes";

type Claim = { car: TrafficDriver; leg: Leg };
type Junction = { holders: Claim[]; first?: Claim };
type Crossing = { leg: Leg; junction: Junction };

const CLAIM_AHEAD_M = 7;
const OVERSHOT_M = 1;
const STUB_M = 8;
const SIDE_BY_SIDE_M = 2.6;
const FLOWING_SPEED = 4;
const PATIENCE_SPREAD_S = 0.7;
const TRIES_TO_TURN_OFF = 3;
const PLACE_M = CAR_LENGTH_M + settings.standstillGapM;

export class JunctionControl {
  readonly #lanes: LaneMap;
  readonly #flow: TrafficFlow;
  readonly #random: Random;
  readonly #junctions = new Map<number, Junction>();
  readonly #turns = new Map<TrafficDriver, readonly Junction[]>();
  readonly #clashes = new Map<Leg, Map<Leg, boolean>>();

  constructor(lanes: LaneMap, flow: TrafficFlow, random: Random) {
    this.#lanes = lanes;
    this.#flow = flow;
    this.#random = random;
  }

  mustStop(car: TrafficDriver, ahead: TrafficDriver | undefined, worldTime: number): boolean {
    const { lane, next } = car.leg;
    const node = lane.endNode;
    if (!next || car.claims.includes(node)) return false;
    const rule = this.#lanes.ruleAt(node);
    if (rule === "free" && next.hasWaitingRoom) return false;
    if (car.toStopLine < -OVERSHOT_M) {
      this.#take(car, legsToClear(car.leg, car.plan));
      return false;
    }
    if (rule === "signal" && !this.#mayGo(car, worldTime)) {
      this.#standBack(car);
      return true;
    }
    if (car.toStopLine > car.brakingDistance + CLAIM_AHEAD_M) return false;
    const isNext = !ahead || ahead.claims.includes(node);
    return !isNext || !this.#claim(car);
  }

  release(car: TrafficDriver, node: number): void {
    car.claims = car.claims.filter((claimed) => claimed !== node);
    const junction = this.#junctions.get(node);
    if (junction) junction.holders = junction.holders.filter((holder) => holder.car !== car);
  }

  releaseAll(car: TrafficDriver): void {
    this.#standBack(car);
    for (const node of car.claims) this.release(car, node);
    car.destination?.expected.delete(car);
    car.destination = undefined;
  }

  #mayGo(car: TrafficDriver, worldTime: number): boolean {
    const { lane } = car.leg;
    if (lane.length < STUB_M || car.waited > settings.runRedAfterSeconds) return true;
    const light = this.#flow.lightAt(lane, worldTime);
    return light === "green" || (light === "yellow" && car.brakingDistance > car.toStopLine);
  }

  #claim(car: TrafficDriver): boolean {
    const isPatient = car.waited < settings.patienceSeconds + (car.id % 5) * PATIENCE_SPREAD_S;
    const legs = legsToClear(car.leg, car.plan);
    if (!hasRoom(legs[legs.length - 1])) {
      this.#standBack(car);
      if (!isPatient) this.#turnOff(car);
      return false;
    }
    const crossings = legs.map((leg) => ({ leg, junction: this.#junctionAt(leg.lane.endNode) }));
    if (crossings.some((crossing) => this.#isTaken(crossing, car))) {
      if (!isPatient) this.#goFirst(car, crossings);
      return false;
    }
    this.#take(car, legs);
    return true;
  }

  #take(car: TrafficDriver, legs: readonly Leg[]): void {
    this.releaseAll(car);
    for (const leg of legs) this.#junctionAt(leg.lane.endNode).holders.push({ car, leg });
    car.claims = legs.map((leg) => leg.lane.endNode);
    car.destination = legs[legs.length - 1].next;
    car.destination?.expected.add(car);
  }

  #isTaken({ leg, junction: { holders, first } }: Crossing, car: TrafficDriver): boolean {
    if (first && first.car !== car && car.leg.lane.hasWaitingRoom && this.#clash(first.leg, leg)) return true;
    return holders.some((holder) => holder.car !== car && this.#clash(holder.leg, leg));
  }

  #goFirst(car: TrafficDriver, crossings: readonly Crossing[]): void {
    if (this.#turns.has(car) || crossings.some(({ junction }) => junction.first)) return;
    for (const { leg, junction } of crossings) junction.first = { car, leg };
    this.#turns.set(car, crossings.map(({ junction }) => junction));
  }

  #standBack(car: TrafficDriver): void {
    for (const junction of this.#turns.get(car) ?? []) junction.first = undefined;
    this.#turns.delete(car);
  }

  #turnOff(car: TrafficDriver): void {
    for (let i = 0; i < TRIES_TO_TURN_OFF; i++) {
      const leg = this.#lanes.chooseLeg(car.leg.lane, this.#random);
      if (!leg) return;
      const plan = this.#lanes.planAfter(leg, [], this.#random);
      const legs = legsToClear(leg, plan);
      if (!hasRoom(legs[legs.length - 1])) continue;
      car.leg = leg;
      car.plan = plan;
      return;
    }
  }

  #junctionAt(node: number): Junction {
    const known = this.#junctions.get(node);
    if (known) return known;
    const junction: Junction = { holders: [] };
    this.#junctions.set(node, junction);
    return junction;
  }

  #clash(a: Leg, b: Leg): boolean {
    if (a.lane === b.lane) return false;
    if (a.next === b.next) return true;
    const [first, second] = a.id < b.id ? [a, b] : [b, a];
    const known = this.#clashes.get(first);
    const clashes = known ?? new Map<Leg, boolean>();
    if (!known) this.#clashes.set(first, clashes);
    const answer = clashes.get(second) ?? pathsMeet(first, second);
    clashes.set(second, answer);
    return answer;
  }
}

function legsToClear(leg: Leg, plan: readonly Leg[]): Leg[] {
  const legs = [leg];
  for (const onward of plan) {
    if (!legs[legs.length - 1].next || legs[legs.length - 1].next?.hasWaitingRoom) break;
    legs.push(onward);
  }
  return legs;
}

function hasRoom({ next, wrecks }: Leg): boolean {
  if (wrecks.size > 0) return false;
  if (!next) return true;
  const { cars, expected, last, jam } = next;
  if (!next.hasWaitingRoom) return !jam && cars.length + expected.size === 0;
  const length = jam?.from ?? next.length;
  const inLine = jam ? cars.filter(({ s }) => s < jam.from).length : cars.length;
  if (length < PLACE_M * (inLine + expected.size + 1)) return false;
  return !last || last.speed > FLOWING_SPEED || last.s >= PLACE_M * (expected.size + 1);
}

function pathsMeet({ path: a, lane }: Leg, { path: b, lane: other }: Leg): boolean {
  const areSiblings = lane.edge === other.edge && lane.heading === other.heading;
  if (!areSiblings && a.some((point) => b.some((spot) => distance(point, spot) < SIDE_BY_SIDE_M))) return true;
  return a.slice(1).some((to, i) => b.slice(1).some((end, j) => segmentsCross(a[i], to, b[j], end) !== undefined));
}
