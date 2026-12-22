import { el } from "../dom";
import { field } from "./fields";

export class StuntReadout {
  readonly #value = field("hud-stunt-value");
  readonly element: HTMLElement;

  constructor(label: string) {
    this.element = el("div", { class: "hud-stunt" }, [el("div", { class: "hud-stunt-label", text: label }), this.#value.element]);
    this.element.hidden = true;
  }

  show(value: string | undefined): void {
    const isHidden = value === undefined;
    if (this.element.hidden !== isHidden) this.element.hidden = isHidden;
    if (value !== undefined) this.#value.set(value);
  }
}
