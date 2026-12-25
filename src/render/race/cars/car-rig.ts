import * as THREE from "three";
import look from "../../../../config/race-look.json";
import type { Point } from "../../../geo/projection";
import bodies from "../../../../config/car-bodies.json";
import type { BodySpec } from "../car-shape/body-spec";
import { blend, clamp } from "../easing";
import { BodyMotion, type MotionSample } from "./body-motion";
import { CarDamage, type Outline } from "./car-damage";
import { WHEELS, wheelPlace } from "./wheels";

export type CarPose = { readonly body: THREE.Matrix4; readonly chassis: THREE.Matrix4; brake: number };
export type CarSample = MotionSample & { x: number; y: number; z: number; steer: number; isBraking: boolean; size: number; isTumbling: boolean };

const JUMP_M = 12;
const GOLDEN_SHARE = 0.618034;
const FULL_CHROMA = 0.5;
const FULL_CIRCLE = 360;
const FULL_TURN = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const paints = new Map<string, THREE.Color>();
const { maxSteer, mostSpokeStep, steerSmoothing, brakeSmoothing, paintSaturation, maxPaintSaturation, warmReds, paintDepth, neutralDepth } = look.cars;

export class CarRig {
  readonly spec: BodySpec;
  readonly paint: THREE.Color;
  readonly seed: number;
  readonly chassis = new THREE.Matrix4();
  readonly body = new THREE.Matrix4();
  readonly motion = new BodyMotion();
  readonly damage = new CarDamage();
  readonly outline: Outline;
  readonly height: number;
  readonly #mostTurn: number;
  brake = 0;
  steer = 0;
  spin = 0;
  #heading = 0;
  readonly #position = new THREE.Vector3(Infinity, 0, 0);
  readonly #euler = new THREE.Euler(0, 0, 0, "YXZ");
  readonly #turn = new THREE.Quaternion();
  readonly #lift = new THREE.Vector3();
  readonly #unit = new THREE.Vector3(1, 1, 1);
  readonly #size = new THREE.Vector3(1, 1, 1);
  readonly #local = new THREE.Matrix4();

  constructor(spec: BodySpec, paint: string, id: number) {
    this.seed = carSeed(id);
    this.spec = spec;
    this.paint = carPaint(paint);
    this.outline = { halfWidth: Math.max(...spec.hull.map((row) => widthOf(row))), front: spec.hull[0][0], rear: spec.hull[spec.hull.length - 1][0] };
    this.#mostTurn = (mostSpokeStep * FULL_TURN) / bodies.wheels[spec.wheel.style].spokes;
    this.height = Math.max(...spec.cabin.map((row) => row[row.length - 1]));
  }

  update(sample: CarSample, dt: number): void {
    const { x, y, z } = sample;
    const hasJumped = Math.hypot(x - this.#position.x, z - this.#position.z) > JUMP_M + Math.abs(sample.speed) * dt;
    if (hasJumped) this.motion.reset(sample);
    else if (sample.isTumbling) this.motion.follow(sample, dt);
    else this.motion.update(sample, dt);
    this.#position.set(x, y, z);
    this.#heading = sample.heading;
    this.brake += ((sample.isBraking ? 1 : 0) - this.brake) * blend(brakeSmoothing, dt);
    this.steer += (clamp(sample.steer, -1, 1) * maxSteer - this.steer) * blend(steerSmoothing, dt);
    const turn = (sample.speed / this.spec.wheel.radius) * dt;
    this.spin = (this.spin + clamp(turn, -this.#mostTurn, this.#mostTurn)) % FULL_TURN;

    const { pitch, roll, squat, lean, heave } = this.motion;
    this.#turn.setFromEuler(this.#euler.set(pitch, -sample.heading, -roll));
    this.chassis.compose(this.#position, this.#turn, this.#size.setScalar(sample.size));
    this.#turn.setFromEuler(this.#euler.set(squat + this.damage.sagPitch, 0, -lean - this.damage.sagLean));
    this.#lift.copy(UP).multiplyScalar(heave);
    this.body.copy(this.chassis).multiply(this.#local.compose(this.#lift, this.#turn, this.#unit));
  }

  placeWheel(index: number, out: THREE.Matrix4): THREE.Matrix4 {
    const { radius, width } = this.spec.wheel;
    const { side, isFront } = WHEELS[index];
    const { x, z } = wheelPlace(this.spec.wheel, index);
    const outwards = side === 1 ? 0 : Math.PI;
    this.#turn.setFromEuler(this.#euler.set(-this.spin * side, outwards - (isFront ? this.steer : 0), 0));
    this.#lift.set(x, radius, z);
    return out.compose(this.#lift, this.#turn, this.#size.set(width, radius, radius)).premultiply(this.chassis);
  }

  bodyPoint(local: readonly number[], out: THREE.Vector3): THREE.Vector3 {
    return out.set(local[0], local[1], local[2]).applyMatrix4(this.body);
  }

  toBody({ x, z }: Point): Point {
    return this.turnToBody({ x: x - this.#position.x, z: z - this.#position.z });
  }

  turnToBody({ x, z }: Point): Point {
    const sin = Math.sin(this.#heading);
    const cos = Math.cos(this.#heading);
    return { x: x * cos + z * sin, z: z * cos - x * sin };
  }

  rearTyreContact(side: number, out: THREE.Vector3): THREE.Vector3 {
    const { trackX, rearZ } = this.spec.wheel;
    return out.set(side * trackX, 0, rearZ).applyMatrix4(this.chassis);
  }
}

export function createCarSample(): CarSample {
  return {
    x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, speed: 0, vy: 0, steer: 0, isGrounded: true, isBraking: false, size: 1, isTumbling: false,
  };
}

export function carSeed(id: number): number {
  return (id * GOLDEN_SHARE) % 1;
}

export function carPaint(paint: string): THREE.Color {
  const known = paints.get(paint) ?? deepen(new THREE.Color(paint));
  paints.set(paint, known);
  return known;
}

function widthOf(row: readonly number[]): number {
  return Math.max(...row.filter((_, column) => column % 2 === 1));
}

function deepen(paint: THREE.Color): THREE.Color {
  const { h, s, l } = paint.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  const chroma = s * (1 - Math.abs(2 * l - 1));
  const depth = THREE.MathUtils.lerp(neutralDepth, paintDepth, Math.min(1, chroma / FULL_CHROMA));
  const hue = h * FULL_CIRCLE < warmReds.until ? h * warmReds.keep : h;
  return paint.setHSL(hue, Math.min(maxPaintSaturation, s * paintSaturation), l * depth, THREE.SRGBColorSpace);
}
