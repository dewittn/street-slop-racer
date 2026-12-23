import map from "../../../config/text/map.json";
import text from "../../../config/text/rush.json";
import type { RushBest } from "../../course/rush-scores";
import type { RaceSetup } from "../../course/types";
import { findCar } from "../../sim/cars";
import { el, fill } from "../dom";
import { countOf } from "./format";

export type RushHandlers = { onRush: () => void; onRushSetup: () => void };

export class RushCard {
  readonly #best = el("p", { class: "rush-card__best" });
  readonly #setup = el("button", { class: "button button--quiet rush-card__setup", attributes: { type: "button", title: text.card.change } });
  readonly element: HTMLElement;

  constructor({ onRush, onRushSetup }: RushHandlers) {
    this.#setup.addEventListener("click", onRushSetup);
    this.element = el("section", { class: "rush-card" }, [
      el("h2", { class: "rush-card__title", text: text.name }),
      el("p", { class: "hint", text: text.card.pitch }),
      this.#best,
      el("button", { class: "button button--rush", text: text.card.start, attributes: { type: "button" }, on: { click: onRush } }),
      this.#setup,
    ]);
  }

  update({ carId, speed, traffic }: RaceSetup, best: RushBest | undefined): void {
    const names = { car: findCar(carId).name, speed: map.setup.speed[speed].label, traffic: map.saved.traffic[traffic] };
    this.#setup.textContent = fill(text.card.setup, names);
    this.#best.hidden = best === undefined;
    if (best) this.#best.textContent = fill(text.card.best, { points: best.points.toLocaleString(), corners: countOf(best.corners, text.card.corners) });
  }
}
