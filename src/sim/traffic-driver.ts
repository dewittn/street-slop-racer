import physics from "../../config/physics.json";
import settings from "../../config/traffic.json";
import type { Random } from "../geo/random";
import type { City } from "../world/city";
import type { Ground } from "../world/ground";
import { collideWithWalls } from "./collision";
import type { Obstacle } from "./traffic";
import type { LaneMap, Leg } from "./traffic-lanes";
import type { TrafficCar, TrafficKind } from "./types";

type Start = { id: number; kind: TrafficKind; paint: string; leg: Leg; s: number };

const CAR_LENGTH_M = 4.6;
const NOSE_M = 2.3;
const LANE_HALF_WIDTH_M = 1.7;
const MAX_HEIGHT_GAP_M = 3;
const LOOK_AHEAD_BASE_M = 14;
const LOOK_AHEAD_SECONDS = 2.6;
const AXLE_M = 1.3;
const TURN_SPEED = 6.5;
const TURN_SLOWDOWN = 2.6;
const TURN_ANGLE_COSINE = 0.85;
const WRECK_HOP = 0.16;
const WRECK_TUMBLE = 0.09;
const YAW_DECAY = 1.3;
const PATIENCE_SPREAD_S = 0.7;
const CREEP_SECONDS = 2.5;
const SAME_WAY_COSINE = 0.7;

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
  vy = 0;
  vz = 0;
  yawRate = 0;
  speed: number;
  isBraking = false;
  isWrecked = false;
  hasLeft = false;
  wreckedFor = 0;
  waited = 0;
  #creepingFor = 0;
  leg: Leg;
  #s: number;
  #tumble = 0;

  constructor({ id, kind, paint, leg, s }: Start, ground: Ground) {
    this.id = id;
    this.kind = kind;
    this.paint = paint;
    this.mass = settings.kinds[kind].massKg;
    this.leg = leg;
    this.#s = s;
    this.speed = this.#cruiseSpeed * 0.7;
    this.y = ground.heightAt(leg.track.at(s).x, leg.track.at(s).z, Infinity);
    this.#takePose(ground, 1);
  }

  get distanceToStopLine(): number {
    return this.leg.stopS - this.#s - NOSE_M;
  }

  get isCreeping(): boolean {
    return this.#creepingFor > 0;
  }

  get #cruiseSpeed(): number {
    return this.leg.lane.edge.speed * settings.kinds[this.kind].speedFactor;
  }

  canStopWithin(gap: number): boolean {
    return this.speed ** 2 / (2 * settings.comfortBraking) < gap;
  }

  drive(dt: number, obstacles: readonly Obstacle[], mustStop: boolean, ground: Ground, lanes: LaneMap, random: Random): void {
    let change = this.#freeAcceleration();
    const lead = this.#findLead(obstacles);
    if (lead) change = Math.min(change, this.#followAcceleration(lead.gap, lead.speed));
    if (mustStop) change = Math.min(change, this.#followAcceleration(this.distanceToStopLine, 0));
    change = Math.max(-settings.hardBraking, change);

    this.speed = Math.max(0, this.speed + change * dt);
    this.isBraking = change < -0.8 || (this.speed < 0.3 && mustStop);
    this.#updatePatience(dt);
    this.#s += this.speed * dt;
    if (this.#s >= this.leg.track.length) this.#startNextLeg(lanes, random);
    this.#takePose(ground, 1 - Math.exp(-10 * dt));
  }

  wreck(impactSpeed: number, tumbleSide: number): void {
    this.isWrecked = true;
    this.isBraking = true;
    this.vy = impactSpeed * WRECK_HOP;
    this.#tumble = tumbleSide * impactSpeed * WRECK_TUMBLE;
  }

  slide(dt: number, city: City): void {
    this.wreckedFor += dt;
    const speed = Math.hypot(this.vx, this.vz);
    const ground = city.ground.heightAt(this.x, this.z, this.y);
    const isAirborne = this.y > ground + 0.02 || this.vy > 0;
    if (speed > 0 && !isAirborne) {
      const kept = Math.max(0, speed - settings.wreckFriction * dt) / speed;
      this.vx *= kept;
      this.vz *= kept;
    }
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.heading += this.yawRate * dt;
    this.yawRate *= Math.exp(-YAW_DECAY * dt * (isAirborne ? 0.3 : 2));
    this.vy -= physics.gravity * dt;
    this.y += this.vy * dt;
    this.roll += this.#tumble * dt;
    if (this.y <= ground) this.#settle(ground, dt);
    if (speed > 0.5) collideWithWalls(this, city.walls);
    this.speed = speed;
  }

  #settle(ground: number, dt: number): void {
    this.y = ground;
    this.vy = 0;
    this.#tumble = 0;
    this.roll *= Math.exp(-7 * dt);
  }

  #updatePatience(dt: number): void {
    this.waited = this.speed < 0.5 ? this.waited + dt : 0;
    this.#creepingFor = Math.max(0, this.#creepingFor - dt);
    const patience = settings.patienceSeconds + (this.id % 5) * PATIENCE_SPREAD_S;
    if (this.waited < patience) return;
    this.waited = 0;
    this.#creepingFor = CREEP_SECONDS;
  }

  #freeAcceleration(): number {
    const { next } = this.leg;
    let target = this.#cruiseSpeed;
    if (next && this.#isTurningInto(next)) {
      const toTurn = Math.max(0, this.leg.stopS - this.#s);
      target = Math.min(target, Math.sqrt(TURN_SPEED ** 2 + 2 * TURN_SLOWDOWN * toTurn));
    }
    if (this.speed > target) return Math.max(-settings.comfortBraking, (target - this.speed) * 2);
    return settings.acceleration * (1 - (this.speed / target) ** 4);
  }

  #isTurningInto(next: NonNullable<Leg["next"]>): boolean {
    const from = this.leg.track.at(Math.max(0, this.leg.stopS - 1));
    const to = next.edge.line.at(next.heading === 1 ? 0 : next.edge.line.length);
    return (from.dirX * to.dirX + from.dirZ * to.dirZ) * next.heading < TURN_ANGLE_COSINE;
  }

  #followAcceleration(gap: number, leadSpeed: number): number {
    const { standstillGapM, headwaySeconds, acceleration, comfortBraking } = settings;
    const closing = this.speed * (this.speed - leadSpeed);
    const wanted = standstillGapM + this.speed * headwaySeconds + closing / (2 * Math.sqrt(acceleration * comfortBraking));
    return acceleration * (1 - (Math.max(0, wanted) / Math.max(0.3, gap)) ** 2);
  }

  #findLead(obstacles: readonly Obstacle[]): { gap: number; speed: number } | undefined {
    const sin = Math.sin(this.heading);
    const cos = Math.cos(this.heading);
    const range = LOOK_AHEAD_BASE_M + this.speed * LOOK_AHEAD_SECONDS;
    let lead: { gap: number; speed: number } | undefined;
    for (const other of obstacles) {
      if (other === (this as Obstacle)) continue;
      const dx = other.x - this.x;
      const dz = other.z - this.z;
      const ahead = dx * sin - dz * cos;
      if (ahead <= 0.5 || ahead > range || Math.abs(dx * cos + dz * sin) > LANE_HALF_WIDTH_M) continue;
      if (Math.abs(other.y - this.y) > MAX_HEIGHT_GAP_M + ahead * 0.3) continue;
      if (this.#creepingFor > 0 && Math.cos(other.heading - this.heading) < SAME_WAY_COSINE) continue;
      const gap = ahead - CAR_LENGTH_M;
      if (!lead || gap < lead.gap) lead = { gap, speed: Math.max(0, other.vx * sin - other.vz * cos) };
    }
    return lead;
  }

  #startNextLeg(lanes: LaneMap, random: Random): void {
    const { next, track } = this.leg;
    if (!next) {
      this.hasLeft = true;
      this.#s = track.length;
      this.speed = 0;
      return;
    }
    this.#s -= track.length;
    this.leg = lanes.buildLeg(next, random, track.at(track.length));
  }

  #takePose(ground: Ground, tiltAmount: number): void {
    const pose = this.leg.track.at(this.#s);
    const front = this.leg.track.at(this.#s + AXLE_M);
    const back = this.leg.track.at(this.#s - AXLE_M);
    const dx = front.x - back.x;
    const dz = front.z - back.z;
    this.x = pose.x;
    this.z = pose.z;
    this.heading = Math.atan2(dx, -dz);
    this.vx = Math.sin(this.heading) * this.speed;
    this.vz = -Math.cos(this.heading) * this.speed;
    this.y = ground.heightAt(pose.x, pose.z, this.y);
    const rise = ground.heightAt(front.x, front.z, this.y) - ground.heightAt(back.x, back.z, this.y);
    this.pitch += (Math.atan2(rise, Math.hypot(dx, dz) || 1) - this.pitch) * tiltAmount;
  }
}
