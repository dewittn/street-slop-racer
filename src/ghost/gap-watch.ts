import settings from "../../config/ghost.json";
import type { Route } from "../course/types";
import type { RaceEvent, RaceView } from "../sim/types";
import type { GhostRun } from "./ghost-run";

const { metresPerSplit, fewestSplits, mostSplits } = settings.gap;
const START_AND_FINISH = 2;

export class GapWatch {
  readonly #best: GhostRun;
  readonly #splits: number[];
  #gatesPassed = 0;

  constructor(best: GhostRun, route: Pick<Route, "isOpen" | "gates" | "raceLength">) {
    this.#best = best;
    this.#splits = route.isOpen && route.gates.length <= START_AND_FINISH ? splitDistances(route.raceLength) : [];
  }

  update({ time, player }: Pick<RaceView, "time" | "player">, events: readonly RaceEvent[]): number | undefined {
    let gap: number | undefined;
    for (const event of events) {
      if (event.type === "gate") gap = this.#gapAtGate(time) ?? gap;
      if (event.type === "finish" && event.isPlayer) return event.seconds - this.#best.seconds;
    }
    while (this.#splits.length > 0 && player.distanceLeft <= this.#splits[0]) {
      gap = time - this.#best.timeAtDistanceLeft(this.#splits[0]);
      this.#splits.shift();
    }
    return gap;
  }

  #gapAtGate(time: number): number | undefined {
    const bestTime = this.#best.gateTimes[this.#gatesPassed++];
    return bestTime === undefined ? undefined : time - bestTime;
  }
}

export function splitDistances(raceLength: number): number[] {
  const count = Math.min(mostSplits, Math.max(fewestSplits, Math.round(raceLength / metresPerSplit) - 1));
  return Array.from({ length: count }, (_, i) => raceLength * (1 - (i + 1) / (count + 1)));
}
