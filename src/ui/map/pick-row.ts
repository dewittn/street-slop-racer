import { el } from "../dom";
import { chevron } from "./sign-shapes";

export type PickRowView = { name: string; note: string; icon?: SVGElement };

export class PickRow {
  readonly element: HTMLButtonElement;
  readonly #value = el("span", { class: "pick-row__value" });
  readonly #name = el("span", { class: "pick-row__name" });
  readonly #note = el("span", { class: "pick-row__note" });

  constructor(label: string, onOpen: () => void) {
    this.element = el("button", { class: "pick-row", attributes: { type: "button" }, on: { click: onOpen } }, [
      el("span", { class: "dial__label", text: label }),
      this.#value,
      chevron(),
    ]);
  }

  show({ name, note, icon }: PickRowView): void {
    this.#name.textContent = name;
    this.#note.textContent = note;
    this.#value.replaceChildren(...(icon ? [icon] : []), el("span", { class: "pick-row__text" }, [this.#name, this.#note]));
  }
}
