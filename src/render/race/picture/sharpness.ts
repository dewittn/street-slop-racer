import look from "../../../../config/race-look.json";

const { sharpness: tuning } = look.renderer;

export class Sharpness {
  #level = 0;
  #seconds = 0;
  #frames = 0;
  #late = 0;
  #calmSeconds = 0;
  #patience = tuning.sharperAfterSeconds;
  #isTrial = false;

  get share(): number {
    return tuning.levels[this.#level];
  }

  watch(frameSeconds: number): boolean {
    if (frameSeconds > tuning.pauseSeconds) {
      this.#startWindow();
      return false;
    }
    this.#seconds += frameSeconds;
    this.#frames++;
    if (frameSeconds > tuning.lateSeconds) this.#late++;
    return this.#seconds >= tuning.windowSeconds && this.#judge();
  }

  #judge(): boolean {
    const lateShare = this.#late / this.#frames;
    const pace = this.#seconds / this.#frames;
    this.#calmSeconds = lateShare > tuning.calmShare ? 0 : this.#calmSeconds + this.#seconds;
    this.#startWindow();
    if (lateShare > tuning.lateShare) return this.#soften(pace > tuning.verySlowSeconds ? 2 : 1);
    if (this.#calmSeconds < this.#patience) return false;
    return this.#sharpen();
  }

  #soften(steps: number): boolean {
    if (this.#isTrial) this.#patience *= tuning.patienceGrowth;
    this.#isTrial = false;
    return this.#moveTo(Math.min(tuning.levels.length - 1, this.#level + steps));
  }

  #sharpen(): boolean {
    this.#calmSeconds = 0;
    this.#isTrial = this.#level > 0;
    return this.#moveTo(Math.max(0, this.#level - 1));
  }

  #moveTo(level: number): boolean {
    const isNew = level !== this.#level;
    this.#level = level;
    return isNew;
  }

  #startWindow(): void {
    this.#seconds = 0;
    this.#frames = 0;
    this.#late = 0;
  }
}
