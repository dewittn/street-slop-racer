import tuning from "../../config/derby.json";
import { RunClock } from "./run-clock";
import type { RaceEvent, RaceView } from "./types";

export type DerbyScore = { cars: number; metres: number; seconds: number };

export class DerbyRun {
  readonly game = "derby";
  readonly clock = new RunClock(tuning.clock);
  isOver = false;
  readonly #score: DerbyScore = { cars: 0, metres: 0, seconds: 0 };

  get score(): Readonly<DerbyScore> {
    return this.#score;
  }

  follow({ time, player }: Pick<RaceView, "time" | "player">, events: readonly RaceEvent[]): RaceEvent[] {
    if (this.isOver) return [...events];
    const elapsed = this.clock.pass(time);
    this.#score.seconds = time;
    this.#score.metres += Math.hypot(player.vehicle.vx, player.vehicle.vz) * elapsed;
    for (const event of events) if (event.type === "ram" || (event.type === "takedown" && event.isByPlayer)) this.#score.cars++;
    this.isOver = this.clock.secondsLeft === 0;
    return [...events, ...(this.isOver ? [{ type: "time-up", isCleared: false } as const] : this.clock.ticks())];
  }
}
