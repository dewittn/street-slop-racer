import look from "../../../../config/race-look.json";
import { blend, clamp, wrapAngle } from "../easing";

export type MotionSample = { heading: number; pitch: number; roll: number; speed: number; vy: number; isGrounded: boolean };

const MAX_STEP_S = 1 / 90;
const MAX_SUBSTEPS = 6;
const { suspension } = look;

export class BodyMotion {
  pitch = 0;
  roll = 0;
  squat = 0;
  lean = 0;
  heave = 0;
  #squatRate = 0;
  #leanRate = 0;
  #heaveRate = 0;
  #push = 0;
  #sideways = 0;
  #last: MotionSample = { heading: 0, pitch: 0, roll: 0, speed: 0, vy: 0, isGrounded: true };

  reset(sample: MotionSample): void {
    Object.assign(this.#last, sample);
    this.pitch = sample.pitch;
    this.roll = sample.roll;
    this.squat = this.lean = this.heave = 0;
    this.#squatRate = this.#leanRate = this.#heaveRate = 0;
    this.#push = this.#sideways = 0;
  }

  follow(sample: MotionSample, dt: number): void {
    Object.assign(this.#last, sample);
    this.pitch = sample.pitch;
    this.roll = sample.roll;
    this.#push = this.#sideways = 0;
    this.#spring(dt);
  }

  update(sample: MotionSample, dt: number): void {
    if (dt <= 0) return;
    const smoothing = blend(suspension.tiltSmoothing, dt);
    this.pitch += (sample.pitch - this.pitch) * smoothing;
    this.roll += (sample.roll - this.roll) * smoothing;

    const yawRate = wrapAngle(sample.heading - this.#last.heading) / dt;
    const load = blend(suspension.loadSmoothing, dt);
    const push = clamp((sample.speed - this.#last.speed) / dt, -suspension.maxLoad, suspension.maxLoad);
    const sideways = clamp(sample.speed * yawRate, -suspension.maxLoad, suspension.maxLoad);
    this.#push += (push - this.#push) * load;
    this.#sideways += (sideways - this.#sideways) * load;
    if (sample.isGrounded && !this.#last.isGrounded) this.#heaveRate += Math.max(-suspension.maxLandingSpeed, this.#last.vy) * suspension.landingDip;
    Object.assign(this.#last, sample);
    this.#spring(dt);
  }

  #spring(dt: number): void {
    if (dt <= 0) return;
    const steps = Math.min(MAX_SUBSTEPS, Math.ceil(dt / MAX_STEP_S));
    const step = dt / steps;
    const squatTarget = clamp(this.#push * suspension.squatPerLoad, -suspension.maxDive, suspension.maxSquat);
    const leanTarget = clamp(-this.#sideways * suspension.leanPerLoad, -suspension.maxLean, suspension.maxLean);
    for (let i = 0; i < steps; i++) {
      this.#squatRate += this.#pull(this.squat, squatTarget, this.#squatRate) * step;
      this.#leanRate += this.#pull(this.lean, leanTarget, this.#leanRate) * step;
      this.#heaveRate += this.#pull(this.heave, 0, this.#heaveRate) * step;
      this.squat += this.#squatRate * step;
      this.lean += this.#leanRate * step;
      this.heave = clamp(this.heave + this.#heaveRate * step, -suspension.maxHeave, suspension.maxHeave);
    }
  }

  #pull(value: number, target: number, rate: number): number {
    return (target - value) * suspension.stiffness - rate * suspension.damping;
  }
}
