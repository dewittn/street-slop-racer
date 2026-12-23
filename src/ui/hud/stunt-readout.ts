import duels from "../../../config/duels.json";
import text from "../../../config/text/race.json";
import { el, fill } from "../dom";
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

export function draftReadout(slipstream: number): string | undefined {
  const { showFrom, building, ready, slingshot } = text.slipstream;
  if (slipstream < showFrom) return undefined;
  if (slipstream > 1) return slingshot;
  return slipstream >= duels.slipstream.slingFrom ? ready : fill(building, { percent: Math.round(slipstream * 100) });
}
