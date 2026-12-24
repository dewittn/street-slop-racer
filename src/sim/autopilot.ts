import duels from "../../config/duels.json";
import physics from "../../config/physics.json";
import settings from "../../config/rivals.json";
import { wrapRouteS } from "../course/planner";
import type { Route } from "../course/types";
import type { Point } from "../geo/projection";
import type { Tuning } from "./cars";
import { findGap, type Blocker, type Way as Gap } from "./gap-finder";
import type { Lean } from "./lean-watch";
import type { Obstacle } from "./traffic";
import type { DriveInput } from "./types";
import type { Vehicle } from "./vehicle";

export type SpeedPlan = { limits: Float32Array; step: number };
export type HeightAt = (point: Point) => number;

type Way = Gap & { isTight?: boolean; isRamming?: boolean };
type Surroundings = { routeS: number; halfWidth: number; obstacles: readonly Obstacle[]; paceFactor: number; lean?: Lean };

const PLAN_STEP_M = 4;
const CURVE_REACH_M = 8;
const MIN_CURVATURE = 0.0005;
const PLAN_PASSES = 2;
const KERB_MARGIN_M = 1.5;
const CAR_WIDTH_M = 1.9;
const BESIDE_M = -5;
const LEAN_LOOK_AHEAD_S = 1;
const LEAN_EXTRA_SPEED = 1;
const { ram } = duels.lean;

export function planSpeeds(route: Route, heightAt: HeightAt, { grip, braking }: Pick<Tuning, "grip" | "braking">): SpeedPlan {
  const count = Math.ceil(route.line.length / PLAN_STEP_M) + 1;
  const limits = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const s = i * PLAN_STEP_M;
    limits[i] = Math.min(cornerSpeed(route, s, grip), crestSpeed(route, s, heightAt));
  }
  for (let pass = 0; pass < PLAN_PASSES; pass++) {
    for (let i = count - 1; i >= 0; i--) {
      const isLast = i === count - 1;
      if (isLast && !route.isCircuit) continue;
      const next = limits[isLast ? 0 : i + 1];
      limits[i] = Math.min(limits[i], Math.sqrt(next * next + 2 * settings.comfortBraking * braking * PLAN_STEP_M));
    }
  }
  return { limits, step: PLAN_STEP_M };
}

function cornerSpeed(route: Route, s: number, grip: number): number {
  const before = route.line.at(wrapRouteS(route, s - CURVE_REACH_M));
  const after = route.line.at(wrapRouteS(route, s + CURVE_REACH_M));
  const cross = before.dirX * after.dirZ - before.dirZ * after.dirX;
  const angle = Math.abs(Math.atan2(cross, before.dirX * after.dirX + before.dirZ * after.dirZ));
  return Math.sqrt((settings.lateralGrip * grip) / Math.max(MIN_CURVATURE, angle / (CURVE_REACH_M * 2)));
}

function crestSpeed(route: Route, s: number, heightAt: HeightAt): number {
  const [before, middle, after] = [s - CURVE_REACH_M, s, s + CURVE_REACH_M].map((position) => {
    return heightAt(route.line.at(wrapRouteS(route, position)));
  });
  const falloff = (2 * middle - before - after) / CURVE_REACH_M ** 2;
  if (falloff < MIN_CURVATURE) return Infinity;
  return settings.crestSpeedFactor * Math.sqrt((physics.gravity * physics.airborneFactor) / falloff);
}

export class Autopilot {
  readonly #route: Route;
  readonly #plan: SpeedPlan;
  readonly #skill: number;
  readonly #homeOffset: number;
  #offset: number;
  #wanted: Way;
  #decisions = 0;

  constructor(route: Route, plan: SpeedPlan, skill: number, homeOffset: number) {
    this.#route = route;
    this.#plan = plan;
    this.#skill = skill;
    this.#homeOffset = homeOffset;
    this.#offset = homeOffset;
    this.#wanted = { offset: homeOffset, speed: Infinity };
  }

  scanRange({ speed, spec }: Vehicle): number {
    const toStop = speed ** 2 / (2 * settings.gaps.brakingShare * spec.braking);
    return Math.max(settings.scanAheadM, toStop + settings.gaps.spareM);
  }

  decide(vehicle: Vehicle, around: Surroundings, dt: number): DriveInput {
    const { state } = vehicle;
    const speed = Math.max(0, state.forwardSpeed);
    if (this.#decisions++ % settings.gaps.thinkEvery === 0) this.#wanted = this.#chooseOffset(vehicle, around);
    const wanted = this.#wanted;
    this.#offset += (wanted.offset - this.#offset) * (1 - Math.exp(-(wanted.isTight ? settings.gaps.response : settings.offsetResponse) * dt));

    const lookAhead = settings.lookAheadBaseM + speed * settings.lookAheadSeconds;
    const target = this.#route.line.offsetAt(wrapRouteS(this.#route, around.routeS + lookAhead), this.#offset + this.#overshoot(vehicle, around, wanted));
    const bearing = Math.atan2(target.x - state.x, -(target.z - state.z));
    const error = Math.atan2(Math.sin(bearing - state.heading), Math.cos(bearing - state.heading));
    const steer = Math.min(1, Math.max(-1, error * settings.steerGain));

    const limit = Math.min(this.#limitAt(around.routeS + speed * 0.12) * this.#skill * around.paceFactor, wanted.speed);
    const excess = speed - limit;
    const isOpenRoad = Math.abs(steer) < 0.2 && this.#straightAhead(around.routeS) && state.boostCharge > 0.25 && excess < -4;
    return {
      throttle: excess < 0 ? Math.min(1, 0.35 - excess * 0.4) : 0,
      brake: excess > 0.8 ? Math.min(1, excess * 0.22) : 0,
      steer,
      eBrake: false,
      boost: isOpenRoad || wanted.isRamming === true,
      horn: false,
    };
  }

  #overshoot({ state }: Vehicle, { routeS, halfWidth }: Surroundings, { isTight, offset }: Way): number {
    if (!isTight) return 0;
    const missing = offset - this.#sideOf(state, routeS);
    const most = Math.max(0, halfWidth - Math.abs(offset));
    return Math.min(most, Math.max(-most, missing * settings.gaps.overshoot));
  }

  #limitAt(s: number): number {
    const index = Math.round(wrapRouteS(this.#route, s) / this.#plan.step);
    return this.#plan.limits[Math.min(this.#plan.limits.length - 1, index)];
  }

  #straightAhead(s: number): boolean {
    for (let ahead = 0; ahead < settings.boostStraightM; ahead += PLAN_STEP_M * 4) {
      if (this.#limitAt(s + ahead) < 45) return false;
    }
    return true;
  }

  #chooseOffset(vehicle: Vehicle, around: Surroundings): Way {
    const reach = Math.max(0.5, around.halfWidth - KERB_MARGIN_M);
    const home = Math.min(reach, Math.max(-reach, this.#homeOffset));
    const crowd = this.#blockersAhead(vehicle, around);
    if (crowd.length >= settings.gaps.crowdFrom) return this.#threadThrough(crowd, vehicle, around);
    const range = Math.max(settings.scanAheadM, vehicle.speed * settings.scanSeconds);
    const blockers = crowd.filter(({ ahead }) => ahead >= 1 && ahead <= range);
    if (blockers.length === 0) return this.#leanOn(vehicle, around, reach) ?? { offset: home, speed: Infinity };

    let best = { offset: this.#offset, room: -Infinity, score: -Infinity };
    for (let offset = -reach; offset <= reach; offset += settings.dodgeStepM / 2) {
      const room = Math.min(...blockers.map((blocker) => Math.abs(blocker.side - offset)));
      const score = Math.min(room, settings.dodgeClearanceM) * 3 - Math.abs(offset - this.#offset) * 0.5 - Math.abs(offset - home) * 0.1;
      if (score > best.score) best = { offset, room, score };
    }
    if (best.room > CAR_WIDTH_M) return { offset: best.offset, speed: Infinity };
    return this.#threadThrough(crowd, vehicle, around);
  }

  #threadThrough(crowd: readonly Blocker[], { state, speed, spec }: Vehicle, { routeS, halfWidth }: Surroundings): Way {
    const reach = Math.max(0.5, halfWidth - settings.gaps.edgeMarginM);
    const driving = { offset: this.#sideOf(state, routeS), speed, reach, braking: settings.gaps.brakingShare * spec.braking };
    return { ...findGap(crowd, driving), isTight: true };
  }

  #leanOn({ state, speed }: Vehicle, { lean, routeS }: Surroundings, reach: number): Way | undefined {
    if (!lean || this.#limitAt(routeS + speed * LEAN_LOOK_AHEAD_S) < speed) return undefined;
    const { target, gapM, isPushing } = lean;
    const theirs = this.#sideOf(target, routeS);
    const apart = this.#sideOf(state, routeS) - theirs;
    const offset = Math.min(reach, Math.max(-reach, theirs + (Math.sign(apart) || 1) * gapM));
    const isRamming = isPushing && Math.abs(apart) < ram.withinM && (state.isBoosting || state.boostCharge > ram.minCharge);
    return { offset, speed: Math.hypot(target.vx, target.vz) + LEAN_EXTRA_SPEED, isRamming };
  }

  #sideOf({ x, z }: Point, s: number): number {
    const { x: lineX, z: lineZ, dirX, dirZ } = this.#route.line.at(wrapRouteS(this.#route, s));
    return (x - lineX) * -dirZ + (z - lineZ) * dirX;
  }

  #blockersAhead(vehicle: Vehicle, around: Surroundings): Blocker[] {
    const { state } = vehicle;
    const pose = this.#route.line.at(wrapRouteS(this.#route, around.routeS));
    const range = this.scanRange(vehicle);
    const blockers: Blocker[] = [];
    for (const other of around.obstacles) {
      if (other === around.lean?.target) continue;
      const dx = other.x - state.x;
      const dz = other.z - state.z;
      const ahead = dx * pose.dirX + dz * pose.dirZ;
      if (ahead < BESIDE_M || ahead > range || Math.abs(other.y - state.y) > 4 + ahead * 0.35) continue;
      const speed = other.vx * pose.dirX + other.vz * pose.dirZ;
      if (speed > vehicle.speed + 1) continue;
      const onRoute = this.#route.line.at(wrapRouteS(this.#route, around.routeS + ahead));
      const side = (other.x - onRoute.x) * -onRoute.dirZ + (other.z - onRoute.z) * onRoute.dirX;
      if (Math.abs(side) < around.halfWidth + 3) blockers.push({ side, ahead, speed });
    }
    return blockers;
  }
}
