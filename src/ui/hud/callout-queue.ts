export type CalloutTone = "go" | "info" | "warning" | "takedown" | "time";
export type Callout = { title: string; detail?: string; tone: CalloutTone; seconds: number; holdSeconds?: number };

export class CalloutQueue {
  #shown: Callout | undefined;
  #waiting: Callout | undefined;
  #age = 0;

  get current(): Callout | undefined {
    return this.#shown;
  }

  get isHolding(): boolean {
    return this.#shown !== undefined && this.#age < (this.#shown.holdSeconds ?? 0);
  }

  offer(callout: Callout): void {
    if (this.isHolding && !callout.holdSeconds) this.#waiting = callout;
    else this.#begin(callout);
  }

  tick(dt: number): void {
    if (!this.#shown) return;
    this.#age += dt;
    if (this.#waiting && !this.isHolding) this.#begin(this.#waiting);
    else if (this.#age >= this.#shown.seconds) this.#shown = undefined;
  }

  clear(): void {
    this.#shown = undefined;
    this.#waiting = undefined;
  }

  #begin(callout: Callout): void {
    this.#shown = callout;
    this.#waiting = undefined;
    this.#age = 0;
  }
}
