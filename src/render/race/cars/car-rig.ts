import * as THREE from "three";
import look from "../../../../config/race-look.json";
import type { BodySpec } from "../car-shape/body-spec";
import { blend } from "../easing";
import { BodyMotion, type MotionSample } from "./body-motion";

export type CarSample = MotionSample & { x: number; y: number; z: number; steer: number; isBraking: boolean; size: number };

const JUMP_M = 12;
const GOLDEN_SHARE = 0.618034;
const FULL_CHROMA = 0.5;
const FULL_CIRCLE = 360;
const FULL_TURN = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const { maxSteer, maxSpin, steerSmoothing, brakeSmoothing, paintSaturation, maxPaintSaturation, warmReds, paintDepth, neutralDepth } = look.cars;

export class CarRig {
  readonly spec: BodySpec;
  readonly paint: THREE.Color;
  readonly seed: number;
  readonly chassis = new THREE.Matrix4();
  readonly body = new THREE.Matrix4();
  readonly motion = new BodyMotion();
  brake = 0;
  steer = 0;
  spin = 0;
  readonly #position = new THREE.Vector3(Infinity, 0, 0);
  readonly #euler = new THREE.Euler(0, 0, 0, "YXZ");
  readonly #turn = new THREE.Quaternion();
  readonly #lift = new THREE.Vector3();
  readonly #unit = new THREE.Vector3(1, 1, 1);
  readonly #size = new THREE.Vector3(1, 1, 1);
  readonly #local = new THREE.Matrix4();

  constructor(spec: BodySpec, paint: string, id: number) {
    this.seed = (id * GOLDEN_SHARE) % 1;
    this.spec = spec;
    this.paint = deepen(new THREE.Color(paint));
  }

  update(sample: CarSample, dt: number): void {
    const { x, y, z } = sample;
    const hasJumped = Math.hypot(x - this.#position.x, z - this.#position.z) > JUMP_M + Math.abs(sample.speed) * dt;
    if (hasJumped) this.motion.reset(sample);
    else this.motion.update(sample, dt);
    this.#position.set(x, y, z);
    this.brake += ((sample.isBraking ? 1 : 0) - this.brake) * blend(brakeSmoothing, dt);
    this.steer += (sample.steer * maxSteer - this.steer) * blend(steerSmoothing, dt);
    const spinRate = Math.min(maxSpin, Math.abs(sample.speed) / this.spec.wheel.radius) * Math.sign(sample.speed);
    this.spin = (this.spin + spinRate * dt) % FULL_TURN;

    const { pitch, roll, squat, lean, heave } = this.motion;
    this.#turn.setFromEuler(this.#euler.set(pitch, -sample.heading, -roll));
    this.chassis.compose(this.#position, this.#turn, this.#size.setScalar(sample.size));
    this.#turn.setFromEuler(this.#euler.set(squat, 0, -lean));
    this.#lift.copy(UP).multiplyScalar(heave);
    this.body.copy(this.chassis).multiply(this.#local.compose(this.#lift, this.#turn, this.#unit));
  }

  bodyPoint(local: readonly number[], out: THREE.Vector3): THREE.Vector3 {
    return out.set(local[0], local[1], local[2]).applyMatrix4(this.body);
  }

  rearTyreContact(side: number, out: THREE.Vector3): THREE.Vector3 {
    const { trackX, rearZ } = this.spec.wheel;
    return out.set(side * trackX, 0, rearZ).applyMatrix4(this.chassis);
  }
}

function deepen(paint: THREE.Color): THREE.Color {
  const { h, s, l } = paint.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  const chroma = s * (1 - Math.abs(2 * l - 1));
  const depth = THREE.MathUtils.lerp(neutralDepth, paintDepth, Math.min(1, chroma / FULL_CHROMA));
  const hue = h * FULL_CIRCLE < warmReds.until ? h * warmReds.keep : h;
  return paint.setHSL(hue, Math.min(maxPaintSaturation, s * paintSaturation), l * depth, THREE.SRGBColorSpace);
}
