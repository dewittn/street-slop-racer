import race from "../../config/race.json";
import type { RaceEvent } from "../sim/types";

const { wreckSlowMotion, takedownSlowMotion } = race;

export class SlowMotion {
  #beat = wreckSlowMotion;
  #elapsed = Infinity;

  watch(events: readonly RaceEvent[]): void {
    if (events.some((event) => event.type === "takedown" && (event.isByPlayer || event.isOfPlayer))) this.#begin(takedownSlowMotion);
    else if (events.some((event) => event.type === "crash" && event.isWreck && event.isPlayer)) this.#begin(wreckSlowMotion);
  }

  get pace(): number {
    const { slowest, holdSeconds, easeSeconds } = this.#beat;
    const eased = Math.min(1, Math.max(0, (this.#elapsed - holdSeconds) / easeSeconds));
    return slowest + (1 - slowest) * eased;
  }

  scale(dt: number): number {
    this.#elapsed += dt;
    return dt * this.pace;
  }

  #begin(beat: typeof wreckSlowMotion): void {
    this.#beat = beat;
    this.#elapsed = 0;
  }
}
