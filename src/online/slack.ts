import settings from "../../config/online.json";

export type Pose = { x: number; y: number; z: number; heading: number; pitch: number; roll: number };

const { seconds, jumpM } = settings.smoothing;
const PLACES = ["x", "y", "z"] as const;
const TURNS = ["heading", "pitch", "roll"] as const;
const FULL_TURN = Math.PI * 2;

export class Slack {
  readonly #left: Pose = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0 };

  take(shown: Pose, corrected: Pose): void {
    const isJump = Math.hypot(shown.x - corrected.x, shown.z - corrected.z) > jumpM;
    for (const name of PLACES) this.#left[name] = isJump ? 0 : shown[name] - corrected[name];
    for (const name of TURNS) this.#left[name] = isJump ? 0 : shortestTurn(shown[name] - corrected[name]);
  }

  ease(dt: number): void {
    const kept = Math.exp(-dt / seconds);
    for (const name of [...PLACES, ...TURNS]) this.#left[name] *= kept;
  }

  show(pose: Pose, out: Pose): void {
    for (const name of [...PLACES, ...TURNS]) out[name] = pose[name] + this.#left[name];
  }
}

export function poseOf({ x, y, z, heading, pitch, roll }: Pose): Pose {
  return { x, y, z, heading, pitch, roll };
}

export function shortestTurn(angle: number): number {
  return angle - FULL_TURN * Math.round(angle / FULL_TURN);
}
