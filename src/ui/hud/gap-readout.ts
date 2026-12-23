import settings from "../../../config/ghost.json";
import text from "../../../config/text/race.json";
import { el } from "../dom";
import { formatGap } from "./format";

const POP = [
  { transform: "scale(1.35)", opacity: 0.2 },
  { transform: "scale(1)", opacity: 1 },
];

export class GapReadout {
  readonly #flashed = el("div", { class: "hud-gap hud-gap--flash", attributes: { hidden: "" } });
  readonly #kept = el("div", { class: "hud-gap", attributes: { hidden: "" } });
  readonly flash: HTMLElement = this.#flashed;
  readonly kept: HTMLElement = this.#kept;
  #remaining = 0;

  show(gap: number): void {
    const value = formatGap(gap);
    for (const element of [this.#flashed, this.#kept]) {
      element.replaceChildren(el("b", { text: value }), el("span", { text: text.gap.label }));
      element.dataset.side = gap <= 0 ? "ahead" : "behind";
      element.hidden = false;
      element.animate?.(POP, { duration: 200, easing: "ease-out" });
    }
    this.#remaining = settings.gap.shownSeconds;
  }

  tick(dt: number): void {
    if (this.#remaining <= 0) return;
    this.#remaining -= dt;
    if (this.#remaining <= 0) this.#flashed.hidden = true;
  }
}
