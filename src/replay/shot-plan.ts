import type { Director } from "./director";
import { SHOT_KINDS } from "./director";
import type { Shot, ShotKind } from "./shots";

export type CameraChoice = "tv" | ShotKind;

export const CAMERA_CHOICES: readonly CameraChoice[] = ["tv", ...SHOT_KINDS];

type Reel = { shots: Shot[]; source: Generator<Shot> };

export class ShotPlan {
  readonly #director: Pick<Director, "plan">;
  readonly #reels = new Map<CameraChoice, Reel>();
  #choice = 0;

  constructor(director: Pick<Director, "plan">) {
    this.#director = director;
  }

  get choice(): CameraChoice {
    return CAMERA_CHOICES[this.#choice];
  }

  next(): void {
    this.#choice = (this.#choice + 1) % CAMERA_CHOICES.length;
  }

  shotAt(time: number): Shot {
    const { shots, source } = this.#reelFor(this.choice);
    while (shots.length === 0 || shots[shots.length - 1].to <= time) {
      const { value, done } = source.next();
      if (done) break;
      shots.push(value);
    }
    let index = shots.length - 1;
    while (index > 0 && shots[index].from > time) index--;
    return shots[index];
  }

  #reelFor(choice: CameraChoice): Reel {
    const known = this.#reels.get(choice);
    if (known) return known;
    const reel = { shots: [], source: this.#director.plan(choice === "tv" ? undefined : [choice]) };
    this.#reels.set(choice, reel);
    return reel;
  }
}
