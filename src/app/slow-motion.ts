import race from "../../config/race.json";
import type { RaceEvent } from "../sim/types";

const { wreckSlowMotion, takedownSlowMotion } = race;

export class SlowMotion {
  #beat = wreckSlowMotion;
  #elapsed = Infinity;

  watch(events: readonly RaceEvent[]): void {
    if (events.some((event) => event.type === "crash" && event.isWreck && event.isPlayer)) this.#begin(wreckSlowMotion);
    else if (events.some((event) => event.type === "takedown" && event.isByPlayer)) this.#begin(takedownSlowMotion);
  }

  scale(dt: number): number {
    const { slowest, holdSeconds, easeSeconds } = this.#beat;
    this.#elapsed += dt;
    const eased = Math.min(1, Math.max(0, (this.#elapsed - holdSeconds) / easeSeconds));
    return dt * (slowest + (1 - slowest) * eased);
  }

  #begin(beat: typeof wreckSlowMotion): void {
    this.#beat = beat;
    this.#elapsed = 0;
  }
}
