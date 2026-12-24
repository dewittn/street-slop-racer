import look from "../../../config/race-look.json";
import race from "../../../config/race.json";
import type { Point } from "../../geo/projection";
import { ease, wrapAngle } from "./easing";

const { swingSeconds, lead, backAfter } = look.camera.takedownShot;
const { slowest, holdSeconds, easeSeconds } = race.takedownSlowMotion;
const SWING_S = swingSeconds * slowest;
const HOLD_S = holdSeconds * slowest;
const RETURN_S = ((easeSeconds * (1 + slowest)) / 2) * backAfter;

export class TakedownShot {
  amount = 0;
  turn = 0;
  #victim?: Point;
  #side = 0;
  #age = 0;

  get isOn(): boolean {
    return this.#victim !== undefined;
  }

  begin(victim: Point): void {
    this.#victim = victim;
    this.#side = 0;
    this.#age = 0;
  }

  end(): void {
    this.#victim = undefined;
    this.amount = 0;
    this.turn = 0;
  }

  update(from: Point, yaw: number, dt: number): void {
    if (!this.#victim) return;
    this.#age += dt;
    if (this.#age >= HOLD_S + RETURN_S) {
      this.end();
      return;
    }
    this.amount = ease(this.#age / SWING_S) * (1 - ease((this.#age - HOLD_S) / RETURN_S));
    this.turn = this.#turnTo(this.#victim, from, yaw) * this.amount;
  }

  #turnTo(victim: Point, from: Point, yaw: number): number {
    const angle = wrapAngle(Math.atan2(victim.x - from.x, from.z - victim.z) - yaw);
    const isAhead = Math.abs(angle) < Math.PI / 2;
    if (isAhead || this.#side === 0) this.#side = Math.sign(angle) || 1;
    const turned = angle * this.#side;
    return Math.max(0, (turned < 0 ? turned + 2 * Math.PI : turned) - lead) * this.#side;
  }
}
