import type { RaceEvent } from "./types";

export type ClockLimits = { seconds: number; lowSeconds: number };

export class RunClock {
  secondsLeft: number;
  readonly #lowSeconds: number;
  #time = 0;
  #shownBefore: number;

  constructor({ seconds, lowSeconds }: ClockLimits) {
    this.secondsLeft = seconds;
    this.#lowSeconds = lowSeconds;
    this.#shownBefore = Math.ceil(seconds);
  }

  get isLow(): boolean {
    return this.secondsLeft <= this.#lowSeconds;
  }

  pass(time: number): number {
    const elapsed = time - this.#time;
    this.#time = time;
    this.#shownBefore = Math.ceil(this.secondsLeft);
    this.secondsLeft = Math.max(0, this.secondsLeft - elapsed);
    return elapsed;
  }

  ticks(): RaceEvent[] {
    const secondsLeft = Math.ceil(this.secondsLeft);
    return secondsLeft < this.#shownBefore && this.isLow ? [{ type: "clock-low", secondsLeft }] : [];
  }
}
