import physics from "../../config/physics.json";
import type { Ground } from "../world/ground";
import type { CarSpec } from "./cars";
import type { DriveInput, VehicleState } from "./types";

export type Footing = { ground: Ground; isOnRoad: boolean };
export type StepReport = { landedAfter: number };

const KMH_PER_MS = 3.6;
const WHEEL_REACH_M = 1.35;
const TRACK_REACH_M = 0.8;
const TILT_RESPONSE = 14;
const AIR_YAW_FACTOR = 0.35;
const AIR_PITCH_RESPONSE = 1.8;
const CLIMB_PROBE_S = 0.02;
const STANDSTILL = 0.4;
const { drift, boost, offRoad } = physics;

export const NO_INPUT: DriveInput = { throttle: 0, brake: 0, steer: 0, eBrake: false, boost: false };

export class Vehicle {
  readonly state: VehicleState;
  readonly spec: CarSpec;
  #straightSeconds = 0;

  constructor(spec: CarSpec, place: { x: number; z: number; heading: number }, ground: Ground) {
    this.spec = spec;
    this.state = {
      ...place,
      y: ground.heightAt(place.x, place.z, Infinity),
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
      boostCharge: boost.initial,
      airTime: 0,
    };
  }

  get speed(): number {
    return Math.hypot(this.state.vx, this.state.vz);
  }

  step(input: DriveInput, footing: Footing, dt: number): StepReport {
    const { state } = this;
    state.steer += (input.steer - state.steer) * blend(physics.steerResponse, dt);
    if (state.isGrounded) this.#drive(input, footing, dt);
    else state.yawRate += (state.steer * AIR_YAW_FACTOR - state.yawRate) * blend(1.5, dt);

    state.heading += state.yawRate * dt;
    state.x += state.vx * dt;
    state.z += state.vz * dt;
    const report = this.#followGround(footing.ground, dt);
    this.#measure();
    return report;
  }

  addBoost(amount: number): void {
    this.state.boostCharge = clamp(this.state.boostCharge + amount, 0, 1);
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
    const grip = state.isDrifting ? this.spec.driftGrip : physics.gripRecovery * (footing.isOnRoad ? 1 : offRoad.gripFactor);
    sideways *= Math.exp(-grip * dt);
    const lost = before - Math.hypot(forward, sideways);
    if (forward > 0) forward += lost * physics.speedKeptInSlide;

    state.yawRate += (this.#targetYaw(input, forward, sideways) - state.yawRate) * blend(physics.yawResponse, dt);
    state.vx = sin * forward + cos * sideways;
    state.vz = -cos * forward + sin * sideways;
  }

  #pull(input: DriveInput, forward: number, { ground, isOnRoad }: Footing, dt: number): number {
    const { state, spec } = this;
    const surface = isOnRoad ? 1 : offRoad.topSpeedFactor;
    const top = (spec.topSpeedKmh / KMH_PER_MS) * surface * (state.isBoosting ? boost.topSpeedFactor * spec.boost : 1);
    const push = spec.acceleration * (state.isBoosting ? boost.accelerationFactor : 1);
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
    const held = input.throttle * drift.throttleHold;
    const deceleration = input.eBrake ? drift.eBrakeDeceleration * (1 - held) : 1.2 * (1 - input.throttle);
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
      if (!canSlide || !input.eBrake || Math.abs(state.steer) < drift.minSteer) return;
      state.isDrifting = true;
      state.yawRate += Math.sign(state.steer) * drift.kickYaw;
      this.#straightSeconds = 0;
      return;
    }
    const angle = Math.abs(Math.atan2(sideways, Math.max(1, forward)));
    const isStraight = angle < drift.exitAngle && !input.eBrake;
    this.#straightSeconds = isStraight ? this.#straightSeconds + dt : 0;
    if (!canSlide || this.#straightSeconds > drift.exitSeconds) state.isDrifting = false;
  }

  #targetYaw(input: DriveInput, forward: number, sideways: number): number {
    const { state, spec } = this;
    const speed = Math.abs(forward);
    if (speed < STANDSTILL) return 0;
    const tightest = Math.min(speed / spec.turnRadiusM, spec.grip / speed);
    const yaw = state.steer * tightest * Math.sign(forward);
    if (!state.isDrifting) return yaw;

    const angle = Math.atan2(-sideways, Math.max(1, forward));
    const isCountering = Math.sign(state.steer) !== Math.sign(angle) && Math.abs(state.steer) > 0.05;
    const steered = yaw * (isCountering ? drift.counterSteerFactor : drift.yawFactor);
    const excess = Math.max(0, Math.abs(angle) - drift.maxAngle);
    const straighten = input.eBrake || Math.abs(state.steer) > 0.05 ? 0 : angle * 1.6;
    return steered - Math.sign(angle) * excess * drift.angleSpring - straighten;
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
    const height = ground.heightAt(state.x, state.z, state.y);
    if (state.isGrounded) {
      const climb = clamp((height - state.y) / dt, -60, 60);
      const drop = (state.vy - climb) / dt;
      if (drop > physics.gravity * physics.airborneFactor && this.speed > 8) {
        state.isGrounded = false;
        state.airTime = 0;
      } else {
        state.vy = climb;
        state.y = height;
        this.#tiltTo(ground, dt);
        return { landedAfter: 0 };
      }
    }
    state.vy -= physics.gravity * dt;
    state.y += state.vy * dt;
    state.airTime += dt;
    state.pitch += (Math.atan2(state.vy, Math.max(8, this.speed)) - state.pitch) * blend(AIR_PITCH_RESPONSE, dt);
    if (state.y > height) return { landedAfter: 0 };
    return { landedAfter: this.#land(ground, height) };
  }

  #land(ground: Ground, height: number): number {
    const { state } = this;
    const { airTime } = state;
    state.y = height;
    state.vy = this.#climbRate(ground, height);
    state.isGrounded = true;
    state.airTime = 0;
    if (airTime > 0.25) {
      state.vx *= physics.landingSpeedKept;
      state.vz *= physics.landingSpeedKept;
    }
    return airTime;
  }

  #climbRate(ground: Ground, height: number): number {
    const { x, y, z, vx, vz } = this.state;
    return (ground.heightAt(x + vx * CLIMB_PROBE_S, z + vz * CLIMB_PROBE_S, y) - height) / CLIMB_PROBE_S;
  }

  #tiltTo(ground: Ground, dt: number): void {
    const { state } = this;
    const { x, y, z, heading } = state;
    const rightX = Math.cos(heading) * TRACK_REACH_M;
    const rightZ = Math.sin(heading) * TRACK_REACH_M;
    const lean = ground.heightAt(x - rightX, z - rightZ, y) - ground.heightAt(x + rightX, z + rightZ, y);
    const amount = blend(TILT_RESPONSE, dt);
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

function blend(rate: number, dt: number): number {
  return 1 - Math.exp(-rate * dt);
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
