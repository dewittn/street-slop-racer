import horns from "../../config/horns.json";
import settings from "../../config/traffic.json";
import type { City } from "../world/city";
import type { Ground } from "../world/ground";
import type { ParkedCar } from "../world/parked-cars";
import type { Obstacle } from "./traffic";
import type { Lane, Leg } from "./traffic-lanes";
import type { Reaction, Side } from "./traffic-manners";
import { Tumble } from "./tumble";
import type { TrafficCar, TrafficKind } from "./types";

export type Lead = { gap: number; speed: number; isWreck?: boolean };
export type Orders = { leads: readonly Lead[]; stopIn?: number; pace: number; lean: number; sideways?: number; push?: number };
type Identity = Pick<TrafficCar, "id" | "kind" | "paint">;
type OnLane = { leg: Leg; s: number; speed: number; lean: number; y: number };

export const CAR_LENGTH_M = 4.6;
export const NOSE_M = CAR_LENGTH_M / 2;
const LANE_HALF_WIDTH_M = 1.7;
const MAX_HEIGHT_GAP_M = 3;
const LOOK_AHEAD_BASE_M = 14;
const LOOK_AHEAD_SECONDS = 2.6;
const AXLE_M = 1.3;
const TURN_SLOWDOWN = 2.6;
const RESTING_SPEED = 0.5;
const SETTLED_M = 1;
const TILT_RESPONSE = 10;
const SHUFFLE_AS_IF = 4;
const STANDING_TURN = 0.8;
const { acceleration, comfortBraking, hardBraking, headwaySeconds, standstillGapM, laneChange } = settings;

export class TrafficDriver implements TrafficCar {
  readonly id: number;
  readonly kind: TrafficKind;
  readonly paint: string;
  readonly mass: number;
  x = 0;
  y = 0;
  z = 0;
  heading = 0;
  pitch = 0;
  roll = 0;
  vx = 0;
  vz = 0;
  yawRate = 0;
  speed = 0;
  isBraking = false;
  wasParked = false;
  hasLeft = false;
  isInLane = false;
  waited = 0;
  isHeldUp = false;
  wreckedBy?: number;
  leg!: Leg;
  plan: Leg[] = [];
  s = 0;
  drift = 0;
  driftTo = 0;
  claims: readonly number[] = [];
  destination?: Lane;
  hazard?: Lead;
  heard = 0;
  heardAt = -Infinity;
  isHeeding = false;
  reaction?: Reaction;
  aside?: Side;
  #acceleration = 0;
  #turnRate = 0;
  #slope = 0;
  #sideways?: number;
  #shownX = 0;
  #shownZ = 0;
  #tumble?: Tumble;

  private constructor({ id, kind, paint }: Identity) {
    this.id = id;
    this.kind = kind;
    this.paint = paint;
    this.mass = settings.kinds[kind].massKg;
  }

  static onLane(identity: Identity, { leg, s, speed, lean, y }: OnLane, ground: Ground): TrafficDriver {
    const car = new TrafficDriver(identity);
    Object.assign(car, { leg, s, speed, y, drift: lean, driftTo: lean, isBraking: speed < RESTING_SPEED });
    car.#takePose(ground, 0);
    car.pitch = Math.atan(car.#slope);
    return car;
  }

  static knockedLoose(id: number, { kind, paint, x, y, z, heading, pitch, roll }: ParkedCar): TrafficDriver {
    const car = new TrafficDriver({ id, kind, paint });
    Object.assign(car, { x, y, z, heading, pitch, roll, wasParked: true });
    car.wreck(0);
    return car;
  }

  get isWrecked(): boolean {
    return this.#tumble !== undefined;
  }

  spanAlong(heading: number): { along: number; across: number } {
    const [sin, cos] = [Math.abs(Math.sin(this.heading - heading)), Math.abs(Math.cos(this.heading - heading))];
    const { halfWidthM } = settings.wreck;
    return { along: cos * NOSE_M + sin * halfWidthM, across: cos * halfWidthM + sin * NOSE_M };
  }

  get toStopLine(): number {
    return this.leg.stopS - this.s - NOSE_M;
  }

  get remaining(): number {
    return this.leg.track.length - this.s;
  }

  get brakingDistance(): number {
    return this.speed ** 2 / (2 * comfortBraking);
  }

  get isChangingLane(): boolean {
    return Math.abs(this.drift - this.driftTo) > SETTLED_M;
  }

  decide({ leads, stopIn, pace, lean, sideways, push = acceleration }: Orders, dt: number, ground: Ground): void {
    this.driftTo = lean;
    this.#sideways = sideways;
    let change = this.#freeAcceleration(pace * settings.kinds[this.kind].speedFactor, push);
    for (const lead of leads) change = Math.min(change, this.#followAcceleration(lead));
    if (stopIn !== undefined) change = Math.min(change, this.#followAcceleration({ gap: stopIn, speed: 0 }));
    this.#acceleration = Math.max(-hardBraking, change);
    this.isBraking = this.#acceleration < -0.8 || (this.speed < RESTING_SPEED && this.#acceleration <= 0.1);
    if (this.speed > 0 || this.#turnRate !== 0 || this.#isShuffling) this.#takePose(ground, dt);
  }

  coast(dt: number, ground: Ground): void {
    this.waited = this.speed < RESTING_SPEED ? this.waited + dt : 0;
    if (this.x !== this.#shownX || this.z !== this.#shownZ) this.#takePose(ground, 0);
    if (this.speed === 0 && this.#acceleration <= 0) return;
    this.speed = Math.max(0, this.speed + this.#acceleration * dt);
    this.s += this.speed * dt;
    this.heading += this.#turnRate * dt;
    this.y += this.#slope * this.speed * dt;
    this.#setVelocity();
    this.#show(this.x + this.vx * dt, this.z + this.vz * dt);
  }

  sees(other: Obstacle, nearestM = 0.5, reachM = LANE_HALF_WIDTH_M): Lead | undefined {
    const sin = Math.sin(this.heading);
    const cos = Math.cos(this.heading);
    const dx = other.x - this.x;
    const dz = other.z - this.z;
    const ahead = dx * sin - dz * cos;
    if (ahead <= nearestM || ahead > LOOK_AHEAD_BASE_M + this.speed * LOOK_AHEAD_SECONDS) return undefined;
    const side = dx * cos + dz * sin - (this.driftTo - this.drift);
    if (Math.abs(side) > reachM || Math.abs(other.y - this.y) > MAX_HEIGHT_GAP_M + ahead * 0.3) return undefined;
    return { gap: ahead - CAR_LENGTH_M, speed: Math.max(0, other.vx * sin - other.vz * cos) };
  }

  seesWreck(wreck: TrafficDriver): Lead | undefined {
    const canPass = this.leg.lane.roadblocks.some((block) => block.wreck === wreck && block.ways.length > 0);
    if (canPass) return undefined;
    const { along, across } = wreck.spanAlong(this.heading);
    const lead = this.sees(wreck, 0, across + settings.wreck.halfWidthM);
    return lead && { gap: lead.gap + NOSE_M - along, speed: lead.speed, isWreck: true };
  }

  wreck(impactSpeed: number): boolean {
    this.isBraking = true;
    if (!this.#tumble) this.#tumble = new Tumble(this, { halfWidthM: settings.wreck.halfWidthM, heightM: settings.kinds[this.kind].heightM });
    return this.#tumble.strike(impactSpeed);
  }

  slide(dt: number, city: City): void {
    this.#tumble?.step(dt, city);
    this.speed = Math.hypot(this.vx, this.vz);
  }

  get #isShuffling(): boolean {
    return this.#sideways !== undefined && this.drift !== this.driftTo;
  }

  #freeAcceleration(pace: number, push: number): number {
    const toTurn = Math.max(0, this.leg.stopS - this.s);
    const target = Math.min(pace, Math.sqrt(this.leg.turnSpeed ** 2 + 2 * TURN_SLOWDOWN * toTurn));
    if (this.speed > target) return Math.max(-comfortBraking, (target - this.speed) * 2);
    return push * (1 - (this.speed / target) ** 4);
  }

  #followAcceleration({ gap, speed }: Lead): number {
    const closing = this.speed * (this.speed - speed);
    const wanted = standstillGapM + this.speed * headwaySeconds + closing / (2 * Math.sqrt(acceleration * comfortBraking));
    return acceleration * (1 - (Math.max(0, wanted) / Math.max(0.3, gap)) ** 2);
  }

  #takePose(ground: Ground, dt: number): void {
    const { track } = this.leg;
    const pose = track.at(this.s);
    const front = track.at(this.s + AXLE_M);
    const back = track.at(this.s - AXLE_M);
    const slide = this.#slideFor(dt);
    this.drift += slide * dt;
    const along = Math.atan2(front.x - back.x, -(front.z - back.z));
    const heading = along + Math.atan2(slide, Math.max(this.#sideways === undefined ? 1 : SHUFFLE_AS_IF, this.speed));
    const isRolling = dt > 0 && this.speed > 0;
    const turn = heading - this.heading;
    this.#turnRate = isRolling ? Math.atan2(Math.sin(turn), Math.cos(turn)) / dt : 0;
    if (!isRolling) this.heading += dt > 0 ? limit(Math.atan2(Math.sin(turn), Math.cos(turn)), STANDING_TURN * dt) : turn;
    this.yawRate = 0;
    this.#setVelocity();
    this.#show(pose.x + Math.cos(along) * this.drift, pose.z + Math.sin(along) * this.drift);
    this.#standOn(ground, dt);
  }

  #slideFor(dt: number): number {
    const missing = this.driftTo - this.drift;
    if (dt === 0 || missing === 0) return 0;
    const { sidewaysSpeed, sidewaysShare } = laneChange;
    const quickest = Math.min(this.#sideways ?? sidewaysSpeed, this.speed * sidewaysShare + (this.#sideways === undefined ? 0 : horns.makeWay.shuffleSpeed));
    return Math.sign(missing) * Math.min(quickest, Math.abs(missing) / dt);
  }

  #standOn(ground: Ground, dt: number): void {
    const { heights, track } = this.leg;
    const [from, to] = [Math.max(0, this.s - AXLE_M), Math.min(track.length, this.s + AXLE_M)];
    const back = heights.at(from, ground, this.y);
    const front = heights.at(to, ground, this.y);
    this.y = (front + back) / 2;
    this.#slope = (front - back) / Math.max(AXLE_M, to - from);
    this.pitch += (Math.atan(this.#slope) - this.pitch) * (1 - Math.exp(-TILT_RESPONSE * dt));
  }

  #setVelocity(): void {
    this.vx = Math.sin(this.heading) * this.speed;
    this.vz = -Math.cos(this.heading) * this.speed;
  }

  #show(x: number, z: number): void {
    this.x = x;
    this.z = z;
    this.#shownX = x;
    this.#shownZ = z;
  }
}

function limit(value: number, most: number): number {
  return Math.min(most, Math.max(-most, value));
}
