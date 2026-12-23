import audio from "../../config/audio.json";

type Maker = () => AudioContext;

const { askAgainSeconds, stuckSeconds } = audio.recovery;
const GESTURES = ["pointerdown", "pointerup", "keydown"];

export class SoundCard {
  readonly #make: Maker;
  #context?: AudioContext;
  #lastTime = 0;
  #stillFor = 0;
  #sinceAsked = 0;

  constructor(page: EventTarget, make: Maker = () => new AudioContext()) {
    this.#make = make;
    for (const gesture of GESTURES) page.addEventListener(gesture, () => this.wake(), { capture: true, passive: true });
  }

  get context(): AudioContext {
    if (!this.#context || this.#context.state === "closed") this.#replace();
    return this.#context!;
  }

  wake(): void {
    const { context } = this;
    this.#sinceAsked = 0;
    if (context.state !== "running") context.resume().catch(() => undefined);
  }

  keepAlive(dt: number): void {
    const { state, currentTime } = this.context;
    this.#sinceAsked += dt;
    if (state !== "running") {
      this.#stillFor = 0;
      if (this.#sinceAsked > askAgainSeconds) this.wake();
      return;
    }
    this.#stillFor = currentTime === this.#lastTime ? this.#stillFor + dt : 0;
    this.#lastTime = currentTime;
    if (this.#stillFor > stuckSeconds) this.#replace();
  }

  #replace(): void {
    const old = this.#context;
    this.#context = this.#make();
    this.#stillFor = 0;
    if (old && old.state !== "closed") old.close().catch(() => undefined);
    this.wake();
  }
}
