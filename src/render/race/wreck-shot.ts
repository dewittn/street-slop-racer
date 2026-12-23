import look from "../../../config/race-look.json";
import type { Point } from "../../geo/projection";
import { blend, wrapAngle } from "./easing";

const { wreckShot: tuning } = look.camera;
const ROOMY = 0.75;

export class WreckShot {
  isOn = false;
  yaw = 0;
  amount = 0;
  kick = 0;
  #isStill = false;

  begin(impulse: Point, cameraYaw: number, roomAt: (yaw: number) => number): void {
    this.isOn = true;
    this.#isStill = false;
    this.kick = 1;
    this.yaw = pickYaw(impulse, cameraYaw, roomAt);
  }

  hold(cameraYaw: number): void {
    this.isOn = true;
    this.#isStill = true;
    this.yaw = cameraYaw;
  }

  end(): void {
    this.isOn = false;
    this.amount = 0;
    this.kick = 0;
  }

  punch(amount: number): void {
    this.kick = Math.max(this.kick, amount);
  }

  update(dt: number): void {
    this.kick *= Math.exp(-tuning.kickDecay * dt);
    if (this.isOn && !this.#isStill) this.amount += (1 - this.amount) * blend(tuning.response, dt);
  }
}

export function pickYaw(impulse: Point, cameraYaw: number, roomAt: (yaw: number) => number): number {
  const offWall = Math.atan2(-impulse.x, impulse.z);
  const sides = [offWall + tuning.offWall, offWall - tuning.offWall];
  sides.sort((a, b) => Math.abs(wrapAngle(a - cameraYaw)) - Math.abs(wrapAngle(b - cameraYaw)));
  const [near, far] = sides;
  const room = roomAt(near);
  return room >= ROOMY || room >= roomAt(far) ? near : far;
}
