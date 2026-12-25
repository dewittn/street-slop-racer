import duels from "../../config/duels.json";
import physics from "../../config/physics.json";
import type { Point } from "../geo/projection";
import type { City } from "../world/city";
import type { Ground } from "../world/ground";
import type { CarSpec } from "./cars";
import { leavesGround } from "./take-off";
import { Tumble } from "./tumble";
import type { DriveInput, VehicleState } from "./types";
import { stayUnderDecks } from "./under-deck";

export type Footing = { ground: Ground; isOnRoad: boolean; roadHeading?: number };
export type StepReport = { landedAfter: number };
export type Daze = typeof physics.collision.shaken;
export type VehicleMemory = { straightSeconds: number; driftSide: number; shakenFor: number; isDazed: boolean; floor: number; slopeFelt: number };
export type Shove = { extra: number; turnPerSpeed: number; mostTurn: number };

const KMH_PER_MS = 3.6;
const WHEEL_REACH_M = 1.35;
const TRACK_REACH_M = 0.8;
const TILT_RESPONSE = 14;
const AIR_PITCH_RESPONSE = 1.8;
const CLIMB_PROBE_S = 0.02;
const STANDSTILL = 0.4;
const LANDING_REACH_M = 1.05;
const IN_CONTROL = { steering: 1, helm: 1 };
const { drift, boost, offRoad, air, wreck, highSpeed, straighten } = physics;
const { shaken } = physics.collision;
const { slipstream, takedown } = duels;

export const NO_INPUT: DriveInput = { throttle: 0, brake: 0, steer: 0, eBrake: false, boost: false, horn: false };

export class Vehicle {
  readonly state: VehicleState;
  readonly spec: CarSpec;
  #straightSeconds = 0;
  #driftSide = 0;
  #shakenFor = 0;
  #daze: Daze = shaken;
  #floor = 0;
  #slopeFelt = 0;
  #tumble?: Tumble;

  constructor(spec: CarSpec, place: { x: number; z: number; heading: number; y?: number }, ground: Ground) {
    this.spec = spec;
    this.state = {
      ...place,
      y: ground.heightAt(place.x, place.z, place.y ?? Infinity),
      pitch: 0,
      roll: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      yawRate: 0,
      forwardSpeed: 0,
      slipAngle: 0,
      steer: 0,
      isGrounded: true,
      isDrifting: false,
      isBraking: false,
      isBoosting: false,
      isSounding: false,
      boostCharge: boost.initial,
      damage: 0,
      slipstream: 0,
      airTime: 0,
    };
    this.settle(ground);
  }

  settle(ground: Ground): void {
    this.#tumble = undefined;
    this.#floor = this.state.y;
    this.#slopeFelt = 0;
    this.#tiltTo(ground, 1);
  }

  get memory(): VehicleMemory {
    return {
      straightSeconds: this.#straightSeconds,
      driftSide: this.#driftSide,
      shakenFor: this.#shakenFor,
      isDazed: this.#daze !== shaken,
      floor: this.#floor,
      slopeFelt: this.#slopeFelt,
    };
  }

  recall(state: VehicleState, { straightSeconds, driftSide, shakenFor, isDazed, floor, slopeFelt }: VehicleMemory): void {
    Object.assign(this.state, state);
    this.#straightSeconds = straightSeconds;
    this.#driftSide = driftSide;
    this.#shakenFor = shakenFor;
    this.#daze = isDazed ? takedown.daze : shaken;
    this.#floor = floor;
    this.#slopeFelt = slopeFelt;
  }

  get isTumbling(): boolean {
    return this.#tumble !== undefined;
  }

  get speed(): number {
    return Math.hypot(this.state.vx, this.state.vz);
  }

  step(input: DriveInput, footing: Footing, dt: number): StepReport {
    const { state } = this;
    state.steer += (input.steer - state.steer) * blend(physics.steerResponse * this.#sharpness(this.speed), dt);
    if (state.isGrounded) this.#drive(input, footing, dt);
    else this.#steerFlight(dt);
    return this.#move(footing.ground, dt);
  }

  wreck(impactSpeed: number): void {
    const { state } = this;
    state.yawRate = (Math.sign(state.yawRate) || 1) * wreck.spin;
    state.vy = Math.min(wreck.maxHop, impactSpeed * wreck.hopShare);
    this.#letGo();
  }

  flip(force: number): void {
    this.state.vy = 0;
    this.#letGo();
    this.#tumble = new Tumble(this.state, { halfWidthM: takedown.boosted.halfWidthM, heightM: this.spec.heightM });
    this.#tumble.strike(force);
  }

  tumble(city: Pick<City, "ground" | "walls">, dt: number): void {
    const { state } = this;
    if (this.#tumble) {
      this.#tumble.step(dt, city);
      this.#measure();
      return;
    }
    if (state.isGrounded) {
      const kept = Math.max(0, this.speed - wreck.friction * dt) / Math.max(this.speed, STANDSTILL);
      state.vx *= kept;
      state.vz *= kept;
      state.yawRate *= Math.exp(-wreck.spinDecay * dt);
    }
    this.#move(city.ground, dt);
  }

  shake(impactSpeed: number, daze: Daze = shaken): void {
    const seconds = Math.min(daze.longestSeconds, impactSpeed * daze.secondsPerSpeed);
    if (seconds < this.#shakenFor) return;
    this.#shakenFor = seconds;
    this.#daze = daze;
  }

  shoveAside(before: Point, { extra, turnPerSpeed, mostTurn }: Shove): void {
    const { state } = this;
    const [sin, cos] = [Math.sin(state.heading), Math.cos(state.heading)];
    const pushed = (state.vx - before.x) * cos + (state.vz - before.z) * sin;
    state.vx += cos * pushed * extra;
    state.vz += sin * pushed * extra;
    state.yawRate = Math.sign(pushed) * Math.min(mostTurn, Math.abs(pushed) * turnPerSpeed);
  }

  addBoost(amount: number): void {
    this.state.boostCharge = clamp(this.state.boostCharge + amount, 0, 1);
  }

  #letGo(): void {
    Object.assign(this.state, { isGrounded: false, airTime: 0, steer: 0, isDrifting: false, isBraking: false, isBoosting: false, slipstream: 0 });
  }

  #move(ground: Ground, dt: number): StepReport {
    const { state } = this;
    state.heading += state.yawRate * dt;
    state.x += state.vx * dt;
    state.z += state.vz * dt;
    const report = this.#followGround(ground, dt);
    this.#measure();
    return report;
  }

  #steerFlight(dt: number): void {
    const { state } = this;
    const turn = state.steer * this.#tightestTurn(this.speed) * air.steerShare;
    const [sin, cos] = [Math.sin(turn * dt), Math.cos(turn * dt)];
    [state.vx, state.vz] = [state.vx * cos - state.vz * sin, state.vx * sin + state.vz * cos];
    state.yawRate += (turn - state.yawRate) * blend(air.yawResponse, dt);
    if (state.forwardSpeed > 0) state.heading += state.slipAngle * blend(air.straighten, dt);
  }

  #drive(input: DriveInput, footing: Footing, dt: number): void {
    const { state } = this;
    const sin = Math.sin(state.heading);
    const cos = Math.cos(state.heading);
    let forward = state.vx * sin - state.vz * cos;
    let sideways = state.vx * cos + state.vz * sin;
    this.#updateBoost(input, dt);
    this.#updateDrift(input, forward, sideways, dt);
    forward += this.#pull(input, forward, footing, dt);
    if (state.isDrifting) forward = this.#slowInSlide(input, forward, dt);

    const before = Math.hypot(forward, sideways);
    sideways *= Math.exp(-this.#sidewaysGrip(footing.isOnRoad) * dt);
    const lost = before - Math.hypot(forward, sideways);
    if (forward > 0) forward += lost * physics.speedKeptInSlide;

    const { steering, helm } = this.#shakenFor > 0 ? this.#daze : IN_CONTROL;
    this.#shakenFor = Math.max(0, this.#shakenFor - dt);
    const response = physics.yawResponse * this.#sharpness(this.speed) * steering;
    state.yawRate += (this.#targetYaw(input, forward, sideways, footing.roadHeading) * helm - state.yawRate) * blend(response, dt);
    state.vx = sin * forward + cos * sideways;
    state.vz = -cos * forward + sin * sideways;
  }

  #sidewaysGrip(isOnRoad: boolean): number {
    if (this.#shakenFor > 0) return this.#daze.grip;
    if (this.state.isDrifting) return this.spec.driftGrip;
    return physics.gripRecovery * (isOnRoad ? 1 : offRoad.gripFactor);
  }

  #pull(input: DriveInput, forward: number, { ground, isOnRoad }: Footing, dt: number): number {
    const { state, spec } = this;
    const surface = isOnRoad ? 1 : offRoad.topSpeedFactor;
    const open = (spec.topSpeedKmh / KMH_PER_MS) * surface * (state.isBoosting ? boost.topSpeedFactor * spec.boost : 1);
    const top = open * (1 + state.slipstream * slipstream.topSpeed);
    const slide = state.isDrifting ? drift.enginePush : 1;
    const draft = 1 + state.slipstream * slipstream.acceleration;
    const push = spec.acceleration * slide * draft * (state.isBoosting ? boost.accelerationFactor : 1);
    const throttle = state.isBoosting ? 1 : input.throttle;
    let change = -forward * (physics.rollingDrag * 0.05 + (isOnRoad ? 0 : offRoad.drag)) * dt;
    if (forward < top) change += throttle * push * (1 - (Math.max(0, forward) / top) ** 2) * dt;
    else change -= (forward - top) * blend(1.4, dt);
    change -= this.#slope(ground) * physics.gravity * physics.slopeFactor * dt;

    state.isBraking = input.brake > 0.05 && forward > STANDSTILL;
    if (state.isBraking) return change - Math.min(forward, input.brake * spec.braking * dt);
    if (input.brake > 0.05 && forward > -physics.reverseSpeed) return change - input.brake * physics.reverseAcceleration * dt;
    if (throttle > 0.05) return change;
    return change - Math.sign(forward) * Math.min(Math.abs(forward), physics.coastBraking * dt);
  }

  #slowInSlide(input: DriveInput, forward: number, dt: number): number {
    const deceleration = input.eBrake ? drift.eBrakeDeceleration : drift.coastDeceleration * (1 - input.throttle);
    return forward - Math.sign(forward) * Math.min(Math.abs(forward), deceleration * dt);
  }

  #updateBoost(input: DriveInput, dt: number): void {
    const { state } = this;
    const needed = state.isBoosting ? 0 : boost.minToStart;
    state.isBoosting = input.boost && state.boostCharge > needed;
    if (state.isBoosting) this.addBoost(-boost.drainPerSecond * dt);
  }

  #updateDrift(input: DriveInput, forward: number, sideways: number, dt: number): void {
    const { state } = this;
    const canSlide = forward > drift.minSpeed;
    if (!state.isDrifting) {
      if (!canSlide || !input.eBrake || Math.abs(state.steer) <= drift.minSteer) return;
      state.isDrifting = true;
      this.#straightSeconds = 0;
      this.#kickTowards(Math.sign(state.steer));
      return;
    }
    if (-this.#steerIn > (input.eBrake ? drift.minSteer : drift.swingSteer)) this.#kickTowards(-this.#driftSide);
    const isHeld = input.eBrake || this.#steerIn > drift.minSteer;
    const isStraight = !isHeld && Math.abs(slideAngle(forward, sideways)) < drift.exitAngle;
    this.#straightSeconds = isStraight ? this.#straightSeconds + dt : 0;
    if (!canSlide || this.#straightSeconds > drift.exitSeconds) state.isDrifting = false;
  }

  get #steerIn(): number {
    return this.state.steer * this.#driftSide;
  }

  #kickTowards(side: number): void {
    this.#driftSide = side;
    this.state.yawRate += clamp(this.state.steer, -1, 1) * drift.kickYaw;
  }

  #targetYaw(input: DriveInput, forward: number, sideways: number, roadHeading?: number): number {
    const speed = Math.abs(forward);
    if (speed < STANDSTILL) return 0;
    if (this.state.isDrifting) return this.#slideYaw(input, forward, sideways);
    return this.state.steer * this.#tightestTurn(speed) * Math.sign(forward) + this.#straightenUp(forward, roadHeading);
  }

  #straightenUp(forward: number, roadHeading: number | undefined): number {
    if (roadHeading === undefined || forward < straighten.minSpeed) return 0;
    const turn = roadHeading - this.state.heading;
    const angle = Math.atan2(Math.sin(turn), Math.cos(turn));
    const nearness = Math.max(0, 1 - (angle / straighten.mostAngle) ** 2);
    const letGo = Math.max(0, 1 - Math.abs(this.state.steer) / straighten.steerFade);
    const most = this.#tightestTurn(forward) * straighten.gripShare;
    return clamp(angle * straighten.response * nearness, -most, most) * letGo;
  }

  #tightestTurn(speed: number): number {
    const grip = this.spec.grip * this.#sharpness(speed);
    return Math.min(speed / this.spec.turnRadiusM, grip / Math.max(speed, STANDSTILL));
  }

  #sharpness(speed: number): number {
    return Math.max(1, speed / highSpeed.from) ** highSpeed.growth;
  }

  #slideYaw(input: DriveInput, forward: number, sideways: number): number {
    const angle = slideAngle(forward, sideways);
    const depth = Math.max(0, (Math.min(1, this.#steerIn) + drift.neutralSteer) / (1 + drift.neutralSteer));
    const reach = this.spec.driftAngle * (input.eBrake ? 1 : drift.sustainFactor);
    const wanted = this.#driftSide * depth * reach;
    const pathTurn = this.spec.driftGrip * Math.sin(angle) * Math.cos(angle);
    return pathTurn + (wanted - angle) * drift.angleResponse;
  }

  #slope(ground: Ground): number {
    const { x, y, z, heading } = this.state;
    const reachX = Math.sin(heading) * WHEEL_REACH_M;
    const reachZ = -Math.cos(heading) * WHEEL_REACH_M;
    const rise = ground.heightAt(x + reachX, z + reachZ, y) - ground.heightAt(x - reachX, z - reachZ, y);
    return clamp(rise / (WHEEL_REACH_M * 2), -0.7, 0.7);
  }

  #followGround(ground: Ground, dt: number): StepReport {
    const { state } = this;
    const height = ground.heightAt(state.x, state.z, state.isGrounded ? state.y : Math.max(this.#floor, state.y - LANDING_REACH_M));
    this.#floor = height;
    if (state.isGrounded) {
      state.vy = this.#slopeFelt * this.speed;
      if (leavesGround(state, ground, height, dt)) {
        state.isGrounded = false;
        state.airTime = 0;
      } else {
        this.#feelSlope(height - state.y, dt);
        state.vy = this.#slopeFelt * this.speed;
        state.y = height;
        this.#tiltTo(ground, blend(TILT_RESPONSE, dt));
        return { landedAfter: 0 };
      }
    }
    state.vy -= physics.gravity * dt;
    state.y += state.vy * dt;
    state.airTime += dt;
    stayUnderDecks(state, height, ground, dt);
    state.pitch += (Math.atan2(state.vy, Math.max(8, this.speed)) - state.pitch) * blend(AIR_PITCH_RESPONSE, dt);
    if (state.y > height) return { landedAfter: 0 };
    return { landedAfter: this.#land(ground, height) };
  }

  #land(ground: Ground, height: number): number {
    const { state } = this;
    const { airTime } = state;
    state.y = height;
    this.#slopeFelt = this.#slopeAhead(ground, height);
    state.vy = this.#slopeFelt * this.speed;
    state.isGrounded = true;
    state.airTime = 0;
    if (airTime > 0.25) {
      state.vx *= physics.landingSpeedKept;
      state.vz *= physics.landingSpeedKept;
    }
    return airTime;
  }

  #feelSlope(rise: number, dt: number): void {
    const metres = this.speed * dt;
    if (metres === 0 || rise > metres * physics.steepestClimb) return;
    const most = physics.sharpestBend * metres;
    this.#slopeFelt += clamp(rise / metres - this.#slopeFelt, -most, most);
  }

  #slopeAhead(ground: Ground, height: number): number {
    const { x, y, z, vx, vz } = this.state;
    const [near, far] = [1, 2].map((probes) => ground.heightAt(x + vx * CLIMB_PROBE_S * probes, z + vz * CLIMB_PROBE_S * probes, y));
    const metres = Math.max(this.speed, STANDSTILL) * CLIMB_PROBE_S;
    const [first, second] = [(near - height) / metres, (far - near) / metres];
    const gentler = Math.abs(first) < Math.abs(second) ? first : second;
    return gentler > physics.steepestClimb ? 0 : gentler;
  }

  #tiltTo(ground: Ground, amount: number): void {
    const { state } = this;
    const { x, y, z, heading } = state;
    const rightX = Math.cos(heading) * TRACK_REACH_M;
    const rightZ = Math.sin(heading) * TRACK_REACH_M;
    const lean = ground.heightAt(x - rightX, z - rightZ, y) - ground.heightAt(x + rightX, z + rightZ, y);
    state.pitch += (Math.atan(this.#slope(ground)) - state.pitch) * amount;
    state.roll += (Math.atan(clamp(lean / (TRACK_REACH_M * 2), -0.7, 0.7)) - state.roll) * amount;
  }

  #measure(): void {
    const { state } = this;
    const sin = Math.sin(state.heading);
    const cos = Math.cos(state.heading);
    state.forwardSpeed = state.vx * sin - state.vz * cos;
    const sideways = state.vx * cos + state.vz * sin;
    state.slipAngle = this.speed > 2 ? Math.atan2(sideways, Math.abs(state.forwardSpeed)) : 0;
  }
}

function slideAngle(forward: number, sideways: number): number {
  return Math.atan2(-sideways, Math.max(1, forward));
}

function blend(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
