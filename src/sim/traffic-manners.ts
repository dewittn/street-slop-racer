import settings from "../../config/horns.json";
import type { Point } from "../geo/projection";
import { createRandom } from "../geo/random";
import type { City } from "../world/city";
import { clearHalfWidth } from "../world/kerbs";
import { laneWidth, type RoadEdge } from "../world/road-network";
import type { SignalRules } from "./horn";
import { RoadLocator } from "./road-locator";
import type { Obstacle } from "./traffic";
import { CAR_LENGTH_M, type Orders, type TrafficDriver } from "./traffic-driver";
import type { Heading, Lane, LaneMap } from "./traffic-lanes";

export type Call = { from: Obstacle; rules: SignalRules; blast: number };
export type Side = "left" | "right";
export type Reaction = { mood: "way" | "wait" | "swerve" | "bolt" | "freeze"; lean: number; from: number; until: number };

type Place = { ahead: number; side: number; alike: number };
type Room = { left: number; right: number };
type Pick = { street: string; way: Point; blast: number };

const SAME_WAY_COSINE = 0.5;
const SAME_LEVEL_M = 4;
const LEVEL_PER_METRE = 0.3;
const FULL_STOP_IN_M = 0.5;
const BACK_IN_LANE_M = 0.05;
const BESIDE_M = CAR_LENGTH_M + 0.8;
const SEED = 4409;
const GOLDEN_SHARE = 0.618034;
const { corridor, makeWay, panic } = settings;

export class TrafficManners {
  readonly answers: TrafficDriver[] = [];
  readonly frightened = new Set<TrafficDriver>();
  readonly #city: City;
  readonly #lanes: LaneMap;
  readonly #locator: RoadLocator;
  readonly #random = createRandom(SEED);
  #gapAt = 0.5;
  #picked?: Pick;

  constructor(city: City, lanes: LaneMap) {
    this.#city = city;
    this.#lanes = lanes;
    this.#locator = new RoadLocator(city);
  }

  hear(cars: readonly TrafficDriver[], call: Call, time: number): void {
    const { from, rules } = call;
    const reach = rules.reachM + Math.hypot(from.vx, from.vz) * rules.reachSeconds;
    this.#chooseGap(call);
    for (const car of cars) {
      if (car.isWrecked || !car.isInLane) continue;
      const place = placeBefore(from, car);
      const width = corridor.halfWidthM + place.ahead * (isCrossing(place) ? corridor.crossingPerMetre : corridor.perMetre);
      if (place.ahead < -corridor.behindM || place.ahead > reach || Math.abs(place.side) > width) continue;
      if (Math.abs(car.y - from.y) > SAME_LEVEL_M + place.ahead * LEVEL_PER_METRE) continue;
      if (car.heard !== call.blast && time - car.heardAt > rules.holdSeconds) this.#notice(car, call, time);
      if (car.isHeeding && !this.frightened.has(car)) this.#giveWay(car, place, call, time);
    }
  }

  adjust(car: TrafficDriver, orders: Orders, time: number): Orders {
    const { reaction } = car;
    if (!reaction || time < reaction.from) return orders;
    if (time >= reaction.until) return this.#goBack(car, orders);
    const { lean } = reaction;
    switch (reaction.mood) {
      case "way":
        return { ...orders, lean: this.#roomFor(car, lean), sideways: makeWay.sidewaysSpeed, pace: this.#isAlone(car.leg.lane) ? Math.min(orders.pace, makeWay.pullOverPace) : orders.pace };
      case "wait":
        return car.toStopLine > 0 ? { ...orders, stopIn: car.toStopLine } : orders;
      case "swerve":
        return { ...orders, lean, sideways: panic.swerveSpeed };
      case "bolt":
        return { ...orders, leads: [], stopIn: undefined, pace: panic.boltPace, push: panic.boltPush };
      case "freeze":
        return { ...orders, stopIn: FULL_STOP_IN_M };
    }
  }

  forget(car: TrafficDriver): void {
    this.frightened.delete(car);
  }

  #goBack(car: TrafficDriver, orders: Orders): Orders {
    this.frightened.delete(car);
    if (Math.abs(car.drift - orders.lean) > BACK_IN_LANE_M) {
      return { ...orders, lean: this.#roomFor(car, orders.lean), sideways: makeWay.sidewaysSpeed };
    }
    car.reaction = undefined;
    car.aside = undefined;
    return orders;
  }

  #roomFor({ leg: { lane }, s, drift }: TrafficDriver, lean: number): number {
    const way = Math.sign(lean - drift);
    let room = Math.abs(lean - drift);
    for (const sibling of this.#lanes.lanesAlong(lane.edge, lane.heading)) {
      if ((sibling.side - lane.side) * way <= 0) continue;
      for (const other of sibling.cars) {
        if (Math.abs(other.s - s) > BESIDE_M) continue;
        room = Math.min(room, (sibling.side + other.drift - lane.side - drift) * way - makeWay.besideM);
      }
    }
    return drift + way * Math.max(0, room);
  }

  #notice(car: TrafficDriver, { rules, blast }: Call, time: number): void {
    car.heard = blast;
    car.heardAt = time;
    car.aside = undefined;
    car.isHeeding = this.#random() < rules.heeds;
    if (this.#random() < rules.answers) this.answers.push(car);
    if (this.#random() < rules.panics) this.#frighten(car, time);
  }

  #frighten(car: TrafficDriver, time: number): void {
    const from = time + reactionSeconds(car);
    const isFast = car.speed > panic.fastFrom;
    const isBold = this.#random() < (isFast ? panic.swerveShare : panic.boltShare);
    if (!isBold) car.reaction = { mood: "freeze", lean: 0, from, until: from + panic.freezeSeconds };
    else if (isFast) car.reaction = { mood: "swerve", lean: this.#swerveOf(car), from, until: from + panic.swerveSeconds };
    else car.reaction = { mood: "bolt", lean: 0, from, until: from + panic.boltSeconds };
    this.frightened.add(car);
  }

  #swerveOf({ leg: { lane } }: TrafficDriver): number {
    const { from, to } = panic.swerveM;
    const most = this.#mostAside(lane.edge);
    const jump = (from + (to - from) * this.#random()) * (this.#random() < 0.5 ? -1 : 1);
    const wanted = Math.abs(lane.side + jump) > most ? lane.side - jump : lane.side + jump;
    return Math.min(most, Math.max(-most, wanted)) - lane.side;
  }

  #giveWay(car: TrafficDriver, place: Place, { from, rules }: Call, time: number): void {
    const waits = isCrossing(place);
    if (waits && !(rules.stopsCrossing && this.#entersPath(car, from, place.ahead))) return;
    const { reaction } = car;
    const isKnown = reaction !== undefined && time < reaction.until;
    car.reaction = {
      mood: waits ? "wait" : "way",
      lean: waits ? 0 : this.#leanAside(car, place.alike < 0),
      from: isKnown ? reaction.from : time + reactionSeconds(car),
      until: time + rules.holdSeconds,
    };
  }

  #entersPath({ leg }: TrafficDriver, from: Obstacle, ahead: number): boolean {
    const node = this.#city.network.nodes[leg.lane.endNode];
    const place = placeBefore(from, { ...node, heading: from.heading });
    return ahead > 0 && place.ahead > 0 && Math.abs(place.side) < corridor.crossingHalfWidthM;
  }

  #leanAside(car: TrafficDriver, isOncoming: boolean): number {
    const { lane } = car.leg;
    const { edge, heading } = lane;
    const siblings = this.#lanes.lanesAlong(edge, heading);
    const rank = siblings.filter(({ side }) => side < lane.side).length;
    const { left, right } = this.#roomOn(edge, heading);
    const { spacingM } = makeWay;
    car.aside ??= rank < this.#lanesLeftOfGap(edge, siblings.length, isOncoming) ? "left" : "right";
    if (car.aside === "left") return Math.min(lane.side, left + rank * spacingM) - lane.side;
    return Math.max(lane.side, right - (siblings.length - 1 - rank) * spacingM) - lane.side;
  }

  #lanesLeftOfGap({ isOneway }: RoadEdge, count: number, isOncoming: boolean): number {
    const share = isOncoming ? 1 - this.#gapAt : this.#gapAt;
    if (isOneway || (count > 1 && !isOncoming)) return Math.round(share * count);
    return this.#city.drivingSide === "right" ? 0 : count;
  }

  #roomOn(edge: RoadEdge, heading: Heading): Room {
    const most = this.#mostAside(edge);
    if (edge.isOneway) return { left: -most, right: most };
    const sides = this.#lanes.lanesAlong(edge, heading).map(({ side }) => side);
    const toLine = laneWidth(edge) / 2 - makeWay.edgeM;
    return this.#city.drivingSide === "right" ? { left: Math.min(...sides) - toLine, right: most } : { left: -most, right: Math.max(...sides) + toLine };
  }

  #mostAside(edge: RoadEdge): number {
    return clearHalfWidth(edge, this.#city.drivingSide) - makeWay.edgeM;
  }

  #isAlone({ edge, heading }: Lane): boolean {
    return this.#lanes.lanesAlong(edge, heading).length < 2;
  }

  #chooseGap({ from, blast }: Call): void {
    const ahead = { x: Math.sin(from.heading), z: -Math.cos(from.heading) };
    const alongRoad = ({ line }: RoadEdge) => {
      const { dirX, dirZ } = line.nearest(from).point;
      return dirX * ahead.x + dirZ * ahead.z;
    };
    const [spot] = this.#locator.spotsUnder(from, (edge) => Math.abs(alongRoad(edge)) > SAME_WAY_COSINE);
    if (!spot || spot.gap > 0) return;
    const { edge, s } = spot;
    const heading: Heading = alongRoad(edge) > 0 ? 1 : -1;
    const lanes = this.#lanes.lanesAlong(edge, heading).length;
    if (lanes === 0) return;
    const pose = edge.line.at(s);
    if (this.#hasPicked({ street: edge.name, way: { x: pose.dirX * heading, z: pose.dirZ * heading }, blast })) return;
    const offset = ((from.x - pose.x) * -pose.dirZ + (from.z - pose.z) * pose.dirX) * heading;
    const { left, right } = this.#roomOn(edge, heading);
    const share = Math.min(1, Math.max(0, (offset - left) / Math.max(1, right - left)));
    this.#gapAt = Math.round(share * lanes) / lanes;
  }

  #hasPicked(now: Pick): boolean {
    const last = this.#picked;
    this.#picked = now;
    return last !== undefined && last.street === now.street && last.blast === now.blast && last.way.x * now.way.x + last.way.z * now.way.z > 0;
  }
}

function placeBefore(from: Obstacle, { x, z, heading }: Point & { heading: number }): Place {
  const [sin, cos] = [Math.sin(from.heading), Math.cos(from.heading)];
  const [dx, dz] = [x - from.x, z - from.z];
  return { ahead: dx * sin - dz * cos, side: dx * cos + dz * sin, alike: Math.cos(heading - from.heading) };
}

function isCrossing({ alike }: Place): boolean {
  return Math.abs(alike) < SAME_WAY_COSINE;
}

function reactionSeconds({ id }: TrafficDriver): number {
  const { from, to } = makeWay.reactionSeconds;
  return from + (to - from) * ((id * GOLDEN_SHARE) % 1);
}
