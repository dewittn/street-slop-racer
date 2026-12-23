import { el } from "../dom";

const SETTLE_S = 0.15;

export class StreetBlade {
  readonly #name = el("span", { class: "hud-blade-name" });
  readonly #plate = el("div", { class: "hud-blade-plate" }, [this.#name]);
  readonly element = el("div", { class: "hud-blade" }, [this.#plate]);
  #shown = "";
  #candidate = "";
  #heldSeconds = 0;

  constructor() {
    this.element.hidden = true;
  }

  update(street: string, dt: number): void {
    if (street === this.#shown) {
      this.#candidate = street;
      return;
    }
    this.#heldSeconds = street === this.#candidate ? this.#heldSeconds + dt : 0;
    this.#candidate = street;
    if (this.#shown === "" || this.#heldSeconds >= SETTLE_S) this.#change(street);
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
