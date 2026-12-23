import settings from "../../config/ghost.json";
import { packColumns, unpackColumns } from "./pack";

export type GhostPose = { x: number; y: number; z: number; heading: number; pitch: number; roll: number };
export type GhostSample = GhostPose & { distanceLeft: number };
export type Ghost = { seconds: number; carId: string; gateTimes: number[]; track: string };

type Channel = keyof GhostSample;

const { sampleSeconds, steps } = settings;
const CHANNELS = Object.keys(steps) as Channel[];
const TELEPORT_M = 20;

export function packRun(samples: readonly GhostSample[]): string {
  return packColumns(CHANNELS.map((channel) => samples.map((sample) => Math.round(sample[channel] / steps[channel]))));
}

export class GhostRun {
  readonly seconds: number;
  readonly carId: string;
  readonly gateTimes: readonly number[];
  readonly #columns: Record<Channel, number[]>;
  readonly #nearest: number[] = [];
  readonly #pose: GhostPose = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0 };

  constructor({ seconds, carId, gateTimes, track }: Ghost) {
    this.seconds = seconds;
    this.carId = carId;
    this.gateTimes = gateTimes;
    const columns = unpackColumns(track, CHANNELS.length);
    if (columns[0].length < 2) throw new Error("the run has no movement in it");
    this.#columns = Object.fromEntries(CHANNELS.map((channel, i) => [channel, columns[i].map((value) => value * steps[channel])])) as Record<Channel, number[]>;
    let nearest = Infinity;
    for (const distance of this.#columns.distanceLeft) this.#nearest.push((nearest = Math.min(nearest, distance)));
  }

  poseAt(time: number): GhostPose {
    const { x, y, z, heading, pitch, roll } = this.#columns;
    const last = x.length - 1;
    const position = Math.min(last, Math.max(0, time / sampleSeconds));
    const index = Math.min(last - 1, Math.floor(position));
    const isTeleport = Math.hypot(x[index + 1] - x[index], z[index + 1] - z[index]) > TELEPORT_M;
    const share = isTeleport ? Math.floor(position - index) : position - index;
    const between = (column: number[]) => column[index] + (column[index + 1] - column[index]) * share;
    this.#pose.x = between(x);
    this.#pose.y = between(y);
    this.#pose.z = between(z);
    this.#pose.heading = between(heading);
    this.#pose.pitch = between(pitch);
    this.#pose.roll = between(roll);
    return this.#pose;
  }

  timeAtDistanceLeft(distance: number): number {
    const after = this.#nearest.findIndex((left) => left <= distance);
    if (after < 0) return this.seconds;
    if (after === 0) return 0;
    const [before, reached] = [this.#nearest[after - 1], this.#nearest[after]];
    return (after - 1 + (before - distance) / (before - reached)) * sampleSeconds;
  }
}
