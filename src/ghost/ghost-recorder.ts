import settings from "../../config/ghost.json";
import type { RaceEvent, Racer, RaceView } from "../sim/types";
import { packRun, type Ghost, type GhostSample } from "./ghost-run";

const { sampleSeconds, longestSeconds } = settings;
const MOST_SAMPLES = Math.floor(longestSeconds / sampleSeconds);
const FULL_TURN = Math.PI * 2;
const TELEPORT_M = 6;
const ANGLES = ["heading", "pitch", "roll"] as const;

type Moment = { time: number; sample: GhostSample };

export class GhostRecorder {
  readonly #samples: GhostSample[] = [];
  readonly #gateTimes: number[] = [];
  #latest?: Moment;

  get gatesPassed(): number {
    return this.#gateTimes.length;
  }

  watch({ phase, time, player }: RaceView, events: readonly RaceEvent[]): void {
    if (phase === "countdown" || this.#samples.length > MOST_SAMPLES) return;
    for (const event of events) if (event.type === "gate") this.#gateTimes.push(roundTime(time));
    if (player.finishTime !== undefined && this.#latest && this.#latest.time >= player.finishTime) return;
    const moment = { time, sample: this.#sampleOf(player) };
    const before = this.#latest ?? { time: 0, sample: moment.sample };
    while (this.#samples.length * sampleSeconds <= time) this.#samples.push(between(before, moment, this.#samples.length * sampleSeconds));
    this.#latest = moment;
  }

  finish({ finishTime, carId }: Racer): Ghost | undefined {
    if (finishTime === undefined || this.#samples.length < 2 || this.#samples.length > MOST_SAMPLES) return undefined;
    return { seconds: finishTime, carId, gateTimes: [...this.#gateTimes], track: packRun(this.#samples) };
  }

  #sampleOf({ vehicle, distanceLeft }: Racer): GhostSample {
    const { x, y, z, heading, pitch, roll } = vehicle;
    const sample = { x, y, z, heading, pitch, roll, distanceLeft };
    const previous = this.#latest?.sample;
    if (previous) for (const angle of ANGLES) sample[angle] = previous[angle] + wrap(sample[angle] - previous[angle]);
    return sample;
  }
}

function between(from: Moment, to: Moment, time: number): GhostSample {
  const isTeleport = Math.hypot(to.sample.x - from.sample.x, to.sample.z - from.sample.z) > TELEPORT_M;
  const span = to.time - from.time;
  if (isTeleport || span <= 0) return to.sample;
  const share = (time - from.time) / span;
  const mixed = { ...to.sample };
  for (const key of Object.keys(mixed) as (keyof GhostSample)[]) mixed[key] = from.sample[key] + (to.sample[key] - from.sample[key]) * share;
  return mixed;
}

function wrap(angle: number): number {
  return angle - FULL_TURN * Math.round(angle / FULL_TURN);
}

function roundTime(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}
