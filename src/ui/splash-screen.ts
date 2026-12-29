import text from "../../config/text/app.json";
import { el } from "./dom";

export class SplashScreen {
  readonly #root: HTMLElement;
  readonly #start: HTMLButtonElement;
  readonly #hint = el("p", { class: "splash-hint", text: text.splash.hint, attributes: { role: "status" } });

  constructor(root: HTMLElement, onStart: () => void) {
    this.#root = root;
    this.#start = el("button", { class: "splash-start", text: text.splash.start, on: { click: () => this.#open(onStart) } });
    root.append(
      el("div", { class: "splash-sign" }, [
        el("h1", { class: "splash-name", text: text.name }),
        el("p", { class: "splash-tagline", text: text.splash.tagline }),
      ]),
      el("div", { class: "splash-go" }, [this.#start, this.#hint]),
    );
    this.#start.focus();
  }

  hide(): void {
    this.#root.hidden = true;
  }

  showProblem(message: string): void {
    this.#hint.textContent = message;
  }

  #open(onStart: () => void): void {
    this.#start.disabled = true;
    this.#hint.textContent = text.splash.opening;
    onStart();
  }
}
