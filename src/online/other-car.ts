import physics from "../../config/physics.json";
import type { Body } from "../sim/collision";
import { shortestTurn, Slack, type Pose } from "./slack";

export type Sighting = Pose & { vx: number; vy: number; vz: number; yawRate: number };

export class OtherCar implements Body, Pose {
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
  seenAt: number;
  #step: number;
  #seen: Sighting;
  #pitchRate = 0;
  #rollRate = 0;
  readonly #slack = new Slack();

  constructor(mass: number, step: number, sighting: Sighting) {
    this.mass = mass;
    this.seenAt = step;
    this.#step = step;
    this.#seen = sighting;
    Object.assign(this, sighting);
  }

  see(step: number, sighting: Sighting, isRolling: boolean): void {
    const seconds = (step - this.seenAt) * physics.stepSeconds;
    const rate = (name: "pitch" | "roll") => (isRolling && seconds > 0 ? shortestTurn(sighting[name] - this.#seen[name]) / seconds : 0);
    this.#pitchRate = rate("pitch");
    this.#rollRate = rate("roll");
    this.seenAt = step;
    this.#step = step;
    this.#seen = sighting;
    Object.assign(this, sighting);
  }

  velocitySince(step: number, { x, y, z }: Pick<Pose, "x" | "y" | "z">): Pick<Sighting, "vx" | "vy" | "vz"> | undefined {
    const seconds = (step - this.seenAt) * physics.stepSeconds;
    if (seconds <= 0) return undefined;
    return { vx: (x - this.#seen.x) / seconds, vy: (y - this.#seen.y) / seconds, vz: (z - this.#seen.z) / seconds };
  }

  advanceTo(step: number): void {
    const seconds = (step - this.#step) * physics.stepSeconds;
    if (seconds <= 0) return;
    this.#step = step;
    this.x += this.vx * seconds;
    this.y += this.vy * seconds;
    this.z += this.vz * seconds;
    this.heading += this.yawRate * seconds;
    this.pitch += this.#pitchRate * seconds;
    this.roll += this.#rollRate * seconds;
  }

  keepShowing(shown: Pose): void {
    this.#slack.take(shown, this);
  }

  show(out: Pose, dt: number): void {
    this.#slack.ease(dt);
    this.#slack.show(this, out);
  }
}
