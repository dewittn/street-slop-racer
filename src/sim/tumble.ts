import physics from "../../config/physics.json";
import settings from "../../config/traffic.json";
import type { City } from "../world/city";
import { collideWithWalls, type Body } from "./collision";

type Shape = { halfWidthM: number; heightM: number };

const { wreck } = settings;
const QUARTER_TURN = Math.PI / 2;
const TOUCHING_M = 0.02;
const RESTING_SPEED = 0.5;
const STILL_SPEED = 0.05;
const STILL_TILT = 0.002;
const ON_WHEELS_COSINE = 0.9;
const STEEPEST_STREET = 0.6;

export class Tumble {
  readonly #body: Body & { roll: number; pitch: number };
  readonly #shape: Shape;
  #vy = 0;
  #rollRate = 0;
  #isResting = false;
  #restX = 0;
  #lastHit = { at: -Infinity, speed: 0 };
  seconds = 0;

  constructor(body: Body & { roll: number; pitch: number }, shape: Shape) {
    this.#body = body;
    this.#shape = shape;
  }

  strike(impactSpeed: number): boolean {
    this.#isResting = false;
    const isSameHit = this.seconds - this.#lastHit.at < wreck.sameHitSeconds && impactSpeed <= this.#lastHit.speed;
    this.#lastHit = { at: this.seconds, speed: isSameHit ? this.#lastHit.speed : impactSpeed };
    if (!isSameHit && impactSpeed >= wreck.tumbleFrom) this.#throwOff(impactSpeed);
    return !isSameHit;
  }

  step(dt: number, city: Pick<City, "ground" | "walls">): void {
    const body = this.#body;
    this.seconds += dt;
    if (this.#isResting && body.x === this.#restX && body.vx === 0 && body.vz === 0) return;
    const groundY = city.ground.heightAt(body.x, body.z, body.y);
    const floor = groundY + liftAt(body.roll, this.#shape);
    const isAirborne = body.y > floor + TOUCHING_M || this.#vy > 0;
    const speed = Math.hypot(body.vx, body.vz);
    if (!isAirborne) this.#scrape(speed, dt);
    const downhill = this.#fallOfGround(groundY, dt, city);
    body.x += body.vx * dt;
    body.z += body.vz * dt;
    body.heading += body.yawRate * dt;
    body.roll += this.#rollRate * dt;
    this.#vy -= physics.gravity * dt;
    body.y += this.#vy * dt;
    if (body.y <= floor) this.#touchDown(floor, downhill, dt);
    if (speed > RESTING_SPEED) collideWithWalls(body, city.walls);
    this.#isResting = !isAirborne && speed < STILL_SPEED && this.#rollRate === 0 && this.#vy === 0 && Math.abs(body.pitch) < STILL_TILT;
    if (this.#isResting) this.#lieStill();
  }

  #lieStill(): void {
    const body = this.#body;
    body.vx = 0;
    body.vz = 0;
    body.yawRate = 0;
    this.#restX = body.x;
  }

  #throwOff(impactSpeed: number): void {
    const { heading, vx, vz } = this.#body;
    const speed = Math.hypot(vx, vz) || 1;
    const rightwards = (vx * Math.cos(heading) + vz * Math.sin(heading)) / speed;
    const share = wreck.leastRollShare + (1 - wreck.leastRollShare) * Math.abs(rightwards);
    const force = impactSpeed - wreck.tumbleFrom;
    this.#vy = Math.max(this.#vy, Math.min(wreck.maxHop, wreck.leastHop + force * wreck.hopPerSpeed));
    this.#rollRate += (Math.sign(rightwards) || 1) * share * Math.min(wreck.maxRoll, force * wreck.rollPerSpeed);
  }

  get #friction(): number {
    return Math.cos(this.#body.roll) > ON_WHEELS_COSINE ? wreck.friction : wreck.bodyFriction;
  }

  #scrape(speed: number, dt: number): void {
    const body = this.#body;
    const kept = speed > 0 ? Math.max(0, speed - this.#friction * dt) / speed : 0;
    body.vx *= kept;
    body.vz *= kept;
    body.yawRate *= Math.exp(-wreck.yawDecay * dt);
    this.#rollRate *= Math.exp(-wreck.rollDecay * dt);
  }

  #fallOfGround(groundY: number, dt: number, { ground }: Pick<City, "ground">): number {
    const { x, y, z, vx, vz } = this.#body;
    const speed = Math.hypot(vx, vz);
    const fall = Math.min(0, ground.heightAt(x + vx * dt, z + vz * dt, y) - groundY) / dt;
    return fall < -speed * STEEPEST_STREET ? 0 : fall;
  }

  #touchDown(floor: number, downhill: number, dt: number): void {
    const body = this.#body;
    body.y = floor + downhill * dt;
    const impact = this.#vy - downhill;
    const isHardLanding = impact < -wreck.bounceFrom;
    this.#vy = downhill - (isHardLanding ? impact * wreck.bounce : 0);
    if (isHardLanding) this.#rollRate *= wreck.rollKept;
    if (isHardLanding || Math.abs(this.#rollRate) > wreck.settleBelow) return;
    this.#rollRate = 0;
    const settling = 1 - Math.exp(-wreck.settleResponse * dt);
    body.roll += (Math.round(body.roll / QUARTER_TURN) * QUARTER_TURN - body.roll) * settling;
    body.pitch *= 1 - settling;
  }
}

export function liftAt(roll: number, { halfWidthM, heightM }: Shape): number {
  return halfWidthM * Math.abs(Math.sin(roll)) + heightM * Math.max(0, -Math.cos(roll));
}
