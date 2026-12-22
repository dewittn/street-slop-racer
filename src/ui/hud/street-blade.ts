import text from "../../../config/text/race.json";
import type { Point } from "../../geo/projection";
import type { City } from "../../world/city";
import { el } from "../dom";
import { pickStreet } from "./race-state";

const SEARCH_M = 20;
const SETTLE_S = 0.15;

export class StreetBlade {
  readonly #name = el("span", { class: "hud-blade-name", text: text.labels.noStreet });
  readonly #plate = el("div", { class: "hud-blade-plate" }, [this.#name]);
  readonly element = el("div", { class: "hud-blade" }, [this.#plate]);
  readonly #city: City;
  #shown = "";
  #candidate = "";
  #heldSeconds = 0;

  constructor(city: City) {
    this.#city = city;
    this.element.hidden = true;
  }

  update(position: Point, dt: number): void {
    const next = pickStreet(this.#shown, this.#city.roads.hitsNear(position, SEARCH_M));
    if (next === this.#shown) {
      this.#candidate = next;
      return;
    }
    this.#heldSeconds = next === this.#candidate ? this.#heldSeconds + dt : 0;
    this.#candidate = next;
    if (this.#shown === "" || this.#heldSeconds >= SETTLE_S) this.#change(next);
  }

  #change(name: string): void {
    this.#shown = name;
    this.#name.textContent = name;
    this.element.hidden = false;
    this.#plate.animate?.(
      [
        { transform: "translateY(-130%)", opacity: 0 },
        { transform: "translateY(8%)", opacity: 1, offset: 0.75 },
        { transform: "translateY(0)", opacity: 1 },
      ],
      { duration: 340, easing: "ease-out" },
    );
  }
}
