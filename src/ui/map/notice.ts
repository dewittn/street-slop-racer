import text from "../../../config/text/map.json";
import { el } from "../dom";

const PASSING_NOTICE_MS = 3200;

export class Notice {
  readonly element: HTMLElement;
  readonly #message = el("p", { class: "notice__message" });
  #timer?: ReturnType<typeof setTimeout>;

  constructor() {
    const dismiss = el("button", {
      class: "button button--quiet notice__dismiss",
      text: text.notice.dismiss,
      attributes: { type: "button" },
      on: { click: () => this.hide() },
    });
    this.element = el("div", { class: "notice", attributes: { role: "alert", hidden: "" } }, [this.#message, dismiss]);
  }

  show(message: string): void {
    clearTimeout(this.#timer);
    this.#message.textContent = message;
    this.element.hidden = false;
  }

  showBriefly(message: string): void {
    this.show(message);
    this.#timer = setTimeout(() => this.hide(), PASSING_NOTICE_MS);
  }

  hide(): void {
    clearTimeout(this.#timer);
    this.element.hidden = true;
  }
}
