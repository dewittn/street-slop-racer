import text from "../../config/text/app.json";
import { el, fill } from "../ui/dom";

export type LoadingStep = keyof typeof text.loading.steps;

const SLOW_AFTER_MS = 6000;

export class LoadingScreen {
  readonly #root: HTMLElement;
  readonly #title = el("h1", { class: "loading-blade" });
  readonly #step = el("p", { class: "loading-step" });
  readonly #note = el("p", { class: "loading-note", text: text.loading.slow, attributes: { hidden: "" } });
  #slowTimer?: ReturnType<typeof setTimeout>;

  constructor(root: HTMLElement, onCancel: () => void, cancelLabel = text.loading.cancel) {
    this.#root = root;
    const cancel = el("button", { class: "loading-cancel", text: cancelLabel, on: { click: onCancel } });
    root.replaceChildren(this.#title, el("div", { class: "loading-road" }), this.#step, this.#note, cancel);
  }

  show(name: string): void {
    this.#title.textContent = fill(text.loading.title, { name });
    this.#step.textContent = "";
    this.#note.hidden = true;
    this.#root.hidden = false;
    clearTimeout(this.#slowTimer);
    this.#slowTimer = setTimeout(() => (this.#note.hidden = false), SLOW_AFTER_MS);
  }

  async announce(step: LoadingStep): Promise<void> {
    this.#step.textContent = text.loading.steps[step];
    await nextPaint();
  }

  hide(): void {
    clearTimeout(this.#slowTimer);
    this.#root.hidden = true;
  }
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
}
