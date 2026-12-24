import physics from "../../config/physics.json";
import settings from "../../config/online.json";
import type { DriveInput } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";

type Stretch = { from: number; until: number; input: DriveInput };

const { forgetAfterSeconds, mostStepsAhead } = settings.input;
const FORGET_AFTER_STEPS = Math.round(forgetAfterSeconds / physics.stepSeconds);

export class InputQueue {
  #stretches: Stretch[] = [];
  #last: DriveInput = NO_INPUT;
  #lastStep = -Infinity;
  #newest?: number;

  push(from: number, steps: number, input: DriveInput, now: number): void {
    const until = from + steps;
    this.#newest = until - 1;
    if (until <= now || from > now + mostStepsAhead) return;
    this.#stretches = [...this.#stretches.filter((earlier) => earlier.from < from), { from, until, input }];
  }

  take(step: number): DriveInput {
    while (this.#stretches.length > 0 && this.#stretches[0].until <= step) this.#remember(this.#stretches.shift()!);
    const [next] = this.#stretches;
    if (next && next.from <= step) return next.input;
    return step - this.#lastStep > FORGET_AFTER_STEPS ? NO_INPUT : this.#last;
  }

  spareAt(step: number): number | undefined {
    return this.#newest === undefined ? undefined : this.#newest - step;
  }

  #remember({ until, input }: Stretch): void {
    this.#last = input;
    this.#lastStep = until;
  }
}
