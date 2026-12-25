import settings from "../../config/traffic.json";
import type { Random } from "../geo/random";
import type { Obstacle } from "./traffic";
import { CAR_LENGTH_M, NOSE_M, type TrafficDriver } from "./traffic-driver";
import type { Lane, LaneMap } from "./traffic-lanes";
import type { LaneQueues } from "./traffic-queues";

const CLEAR_OF_START_M = 8;
const CLEAR_OF_END_M = 18;
const OPEN_ROAD_M = 60;
const GAP_PER_SPEED = 0.5;
const SAME_LEVEL_M = 3;
const { laneChange: rules } = settings;

export class LaneChanges {
  readonly #lanes: LaneMap;
  readonly #queues: LaneQueues;
  readonly #random: Random;
  #clock = 0;

  constructor(lanes: LaneMap, queues: LaneQueues, random: Random) {
    this.#lanes = lanes;
    this.#queues = queues;
    this.#random = random;
  }

  consider(cars: readonly TrafficDriver[], dt: number, racers: readonly Obstacle[]): void {
    const turns = Math.round(rules.everySeconds / dt);
    const turn = this.#clock++ % turns;
    for (const car of cars) if (car.id % turns === turn) this.#tryLanes(car, racers);
  }

  #tryLanes(car: TrafficDriver, racers: readonly Obstacle[]): void {
    if (car.isWrecked) return;
    const { lane } = car.leg;
    if (car.reaction || car.hasLeft || car.claims.length > 0 || car.isChangingLane) return;
    if (car.s < CLEAR_OF_START_M || car.s > lane.length - CLEAR_OF_END_M) return;
    const siblings = this.#lanes.lanesAlong(lane.edge, lane.heading);
    if (siblings.length < 2) return;
    if (gapAhead(car) < rules.swingGapM) return;
    const wanted = Math.min(roomAhead(car, lane, car.s), car.hazard?.gap ?? Infinity) + rules.gainM;
    if (wanted > OPEN_ROAD_M) return;
    const place = siblings.indexOf(lane);
    for (const other of [siblings[place - 1], siblings[place + 1]]) {
      if (!other) continue;
      const s = (car.s / lane.length) * other.length;
      if (roomAhead(car, other, s) < wanted || !hasGap(car, other, s) || isInTheWay(car, other, racers)) continue;
      this.#move(car, other, s);
      return;
    }
  }

  #move(car: TrafficDriver, to: Lane, s: number): void {
    const leg = this.#lanes.chooseLeg(to, this.#random);
    if (!leg) return;
    const { side } = car.leg.lane;
    this.#queues.leave(car);
    car.drift += side - to.side;
    car.leg = leg;
    car.plan = this.#lanes.planAfter(leg, [], this.#random);
    car.s = s;
    this.#queues.join(car);
  }
}

function roomAhead(car: TrafficDriver, lane: Lane, s: number): number {
  const ahead = lane.cars.findLast((other) => other !== car && other.s >= s);
  const wreck = lane.roadblocks.find(({ to, ways }) => ways.length === 0 && to > s - NOSE_M);
  return Math.min(ahead ? ahead.s - s - CAR_LENGTH_M + ahead.speed : OPEN_ROAD_M * 2, wreck ? wreck.from - s - NOSE_M : Infinity);
}

function gapAhead(car: TrafficDriver): number {
  const { cars } = car.leg.lane;
  const ahead = cars[cars.indexOf(car) - 1];
  return Math.min(ahead ? ahead.s - car.s - CAR_LENGTH_M : Infinity, car.hazard?.gap ?? Infinity);
}

function hasGap(car: TrafficDriver, lane: Lane, s: number): boolean {
  return lane.cars.every((other) => {
    const gap = Math.abs(other.s - s) - CAR_LENGTH_M;
    const least = other.s >= s ? rules.frontGapM + car.speed * GAP_PER_SPEED : rules.rearGapM + other.speed * GAP_PER_SPEED;
    return gap > least;
  });
}

function isInTheWay(car: TrafficDriver, to: Lane, racers: readonly Obstacle[]): boolean {
  const { dirX, dirZ } = car.leg.lane.line.at(car.s);
  const shift = to.side - car.leg.lane.side;
  return racers.some((racer) => {
    const dx = racer.x - car.x;
    const dz = racer.z - car.z;
    const ahead = dx * dirX + dz * dirZ;
    const side = dx * -dirZ + dz * dirX;
    const closing = racer.vx * dirX + racer.vz * dirZ - car.speed;
    const isBeside = Math.abs(side - shift / 2) < Math.abs(shift) && Math.abs(racer.y - car.y) < SAME_LEVEL_M;
    return isBeside && ahead < rules.racerGapM && ahead > -rules.racerGapM - Math.max(0, closing) * rules.racerSeconds;
  });
}
