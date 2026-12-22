import race from "../../config/race.json";
import type { RaceEvent } from "../sim/types";

const { slowest, holdSeconds, easeSeconds } = race.wreckSlowMotion;

export class SlowMotion {
  #elapsed = Infinity;

  watch(events: readonly RaceEvent[]): void {
    if (events.some((event) => event.type === "crash" && event.isWreck && event.isPlayer)) this.#elapsed = 0;
  }

  scale(dt: number): number {
    this.#elapsed += dt;
    const eased = Math.min(1, Math.max(0, (this.#elapsed - holdSeconds) / easeSeconds));
    return dt * (slowest + (1 - slowest) * eased);
  }
}
