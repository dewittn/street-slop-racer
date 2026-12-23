import type { Point } from "../geo/projection";
import type { Random } from "../geo/random";
import type { JunctionControl } from "./traffic-junctions";
import { CAR_LENGTH_M, type Lead, type TrafficDriver } from "./traffic-driver";
import type { Lane, LaneMap } from "./traffic-lanes";

const LOOK_BEYOND_M = 90;
const ZIP_REACH_M = 60;
const ZIP_LEAST_GAP_M = 1.5;
const SHARED_NOTICE_M = 8;
const SHARED_HALF_WIDTH_M = 2.2;
const SAME_WAY_COSINE = 0.6;

export type Nearby = (point: Point, radius: number, visit: (car: TrafficDriver) => void) => void;

export class LaneQueues {
  readonly busy = new Set<Lane>();
  readonly #lanes: LaneMap;
  readonly #junctions: JunctionControl;
  readonly #random: Random;
  readonly #nearby: Nearby;

  constructor(lanes: LaneMap, junctions: JunctionControl, random: Random, nearby: Nearby) {
    this.#lanes = lanes;
    this.#junctions = junctions;
    this.#random = random;
    this.#nearby = nearby;
  }

  join(car: TrafficDriver): void {
    const { lane } = car.leg;
    let place = lane.cars.length;
    while (place > 0 && lane.cars[place - 1].s < car.s) place--;
    lane.cars.splice(place, 0, car);
    if (lane.expected.delete(car)) car.destination = undefined;
    this.busy.add(lane);
    car.isInLane = true;
  }

  leave(car: TrafficDriver): void {
    this.#junctions.releaseAll(car);
    this.#stepOut(car);
  }

  #stepOut(car: TrafficDriver): void {
    const { lane } = car.leg;
    const place = lane.cars.indexOf(car);
    if (place >= 0) lane.cars.splice(place, 1);
    car.isInLane = false;
    if (lane.cars.length === 0) this.busy.delete(lane);
  }

  advance(car: TrafficDriver): void {
    const { next, track } = car.leg;
    if (car.s < track.length) return;
    this.#junctions.release(car, car.leg.lane.endNode);
    this.#stepOut(car);
    if (!next) {
      car.hasLeft = true;
      return;
    }
    const leg = car.plan.shift() ?? this.#lanes.chooseLeg(next, this.#random);
    if (!leg) return;
    car.s -= track.length;
    car.leg = leg;
    this.#lanes.planAfter(leg, car.plan, this.#random);
    this.join(car);
  }

  leadsFor(car: TrafficDriver, ahead: TrafficDriver | undefined): Lead[] {
    const leads: Lead[] = [];
    if (car.hazard) leads.push(car.hazard);
    if (ahead) leads.push({ gap: ahead.s - car.s - CAR_LENGTH_M, speed: ahead.speed });
    else this.#lookBeyond(car, leads);
    if (this.#lanes.isShared(car)) this.#lookAround(car, leads);
    if (car.leg.next && car.leg.next.feeders.length > 1 && car.remaining < ZIP_REACH_M) this.#zip(car, car.leg.next, leads);
    return leads;
  }

  #lookBeyond({ leg, plan, remaining }: TrafficDriver, leads: Lead[]): void {
    let reach = remaining;
    for (let i = -1; i < plan.length; i++) {
      const { next, track } = i < 0 ? leg : plan[i];
      if (i >= 0) reach += track.length;
      const last = next?.last;
      if (last) leads.push({ gap: reach + last.s - CAR_LENGTH_M, speed: last.speed });
      if (last || reach > LOOK_BEYOND_M) return;
    }
  }

  #lookAround(car: TrafficDriver, leads: Lead[]): void {
    const { edge } = car.leg.lane;
    this.#nearby(car, SHARED_NOTICE_M + car.speed, (other) => {
      if (other.leg.lane.edge === edge || other.isWrecked || Math.cos(other.heading - car.heading) < SAME_WAY_COSINE) return;
      const lead = car.sees(other, 0, SHARED_HALF_WIDTH_M);
      if (lead && !goesFirst(car, lead, other)) leads.push(lead);
    });
  }

  #zip(car: TrafficDriver, target: Lane, leads: Lead[]): void {
    const needsClaim = !target.hasWaitingRoom || this.#lanes.ruleAt(target.startNode) !== "free";
    for (const feeder of target.feeders) {
      if (feeder === car.leg.lane) continue;
      const rival = nearestAhead(feeder, target, car, needsClaim);
      if (rival) leads.push({ gap: Math.max(ZIP_LEAST_GAP_M, car.remaining - rival.remaining - CAR_LENGTH_M), speed: rival.speed });
    }
  }
}

function goesFirst(car: TrafficDriver, { gap }: Lead, other: TrafficDriver): boolean {
  const seen = other.sees(car, 0, SHARED_HALF_WIDTH_M);
  return seen !== undefined && (seen.gap > gap || (seen.gap === gap && other.id > car.id));
}

function nearestAhead({ cars }: Lane, target: Lane, car: TrafficDriver, needsClaim: boolean): TrafficDriver | undefined {
  let nearest: TrafficDriver | undefined;
  for (const other of cars) {
    const { remaining } = other;
    if (remaining > car.remaining || (remaining === car.remaining && other.id > car.id)) break;
    if (other.leg.next !== target || (needsClaim && !other.claims.includes(target.startNode))) continue;
    nearest = other;
  }
  return nearest;
}
