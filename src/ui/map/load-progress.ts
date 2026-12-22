import cars from "../../../config/cars.json";
import text from "../../../config/text/map.json";
import { el, fill } from "../dom";
import settings from "../../../config/map.json";
import { carIcon, signIcon } from "./sign-shapes";

type LoadProgressHandlers = { onCancel: () => void; onRetry: () => void };

const TICK_MS = 250;
const CAR_PAINT = cars.cars[0].paint;

export class LoadProgress {
  readonly body: HTMLElement;
  readonly footer: HTMLElement;
  readonly #elapsed = el("p", { class: "loading__elapsed" });
  readonly #message = el("p", { class: "loading__message", attributes: { role: "status" } });
  readonly #road = el("div", { class: "loading__road", attributes: { "aria-hidden": "true" } }, [carIcon(CAR_PAINT), signIcon("erase")]);
  readonly #retry: HTMLButtonElement;
  readonly #cancel: HTMLButtonElement;
  #timer?: ReturnType<typeof setInterval>;

  constructor({ onCancel, onRetry }: LoadProgressHandlers) {
    this.#retry = el("button", {
      class: "button button--primary",
      text: text.loading.retry,
      attributes: { type: "button" },
      on: { click: onRetry },
    });
    this.#cancel = el("button", { class: "button", attributes: { type: "button" }, on: { click: onCancel } });
    this.body = el("section", { class: "loading" }, [
      this.#elapsed,
      this.#road,
      this.#message,
      el("p", { class: "hint", text: text.loading.onceOnly }),
    ]);
    this.footer = el("div", { class: "actions" }, [this.#retry, this.#cancel]);
  }

  start(): void {
    this.stop();
    const startedAt = performance.now();
    const tick = () => {
      const seconds = Math.floor((performance.now() - startedAt) / 1000);
      this.#elapsed.textContent = fill(text.loading.elapsed, { seconds });
      this.#say(messageAfter(seconds));
    };
    this.body.classList.remove("has-failed");
    this.#retry.hidden = true;
    this.#cancel.textContent = text.loading.cancel;
    tick();
    this.#timer = setInterval(tick, TICK_MS);
  }

  stop(): void {
    clearInterval(this.#timer);
  }

  fail(reason: string): void {
    this.stop();
    this.body.classList.add("has-failed");
    this.#retry.hidden = false;
    this.#cancel.textContent = text.loading.pickAnother;
    this.#say(reason);
  }

  #say(message: string): void {
    if (this.#message.textContent !== message) this.#message.textContent = message;
  }
}

function messageAfter(seconds: number): string {
  if (seconds < settings.loadingSlowSeconds) return text.loading.early;
  return seconds < settings.loadingVerySlowSeconds ? text.loading.slow : text.loading.verySlow;
}
