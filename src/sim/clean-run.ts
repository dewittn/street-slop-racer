import rules from "../../config/scoring.json";
import type { RaceEvent } from "./types";

const { minSpeed, fullAfterSeconds, boostPerSecond } = rules.cleanRun;

export class CleanRun {
  #seconds = 0;

  get share(): number {
    return Math.min(1, this.#seconds / fullAfterSeconds);
  }

  hear(events: readonly RaceEvent[]): void {
    if (events.some(spoilsIt)) this.#seconds = 0;
  }

  earn(speed: number, dt: number): number {
    if (speed < minSpeed) return 0;
    this.#seconds += dt;
    return this.#rate * dt;
  }

  forfeit(dt: number): number {
    return this.#rate * dt;
  }

  get #rate(): number {
    const { first, full } = boostPerSecond;
    return first + (full - first) * this.share;
  }
}

function spoilsIt(event: RaceEvent): boolean {
  switch (event.type) {
    case "crash":
    case "scrape":
    case "traffic-hit":
    case "respawn":
      return event.isPlayer;
    default:
      return false;
  }
}
