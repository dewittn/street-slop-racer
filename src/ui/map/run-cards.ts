import text from "../../../config/text/map.json";
import derby from "../../../config/text/derby.json";
import rush from "../../../config/text/rush.json";
import type { DerbyBest } from "../../course/derby-scores";
import type { RushBest } from "../../course/rush-scores";
import type { RaceSetup } from "../../course/types";
import { findCar } from "../../sim/cars";
import { el, fill } from "../dom";
import { countOf } from "./format";

export type RunHandlers = { onRush: () => void; onDerby: () => void; onRunSetup: () => void };
export type RunBests = { rush?: RushBest; derby?: DerbyBest };
type CardText = { name: string; card: { pitch: string; start: string } };

class RunCard {
  readonly #best = el("p", { class: "run-card__best" });
  readonly element: HTMLElement;

  constructor({ name, card }: CardText, onPlay: () => void) {
    this.element = el("section", { class: "run-card" }, [
      el("h2", { class: "run-card__title", text: name }),
      el("p", { class: "hint", text: card.pitch }),
      this.#best,
      el("button", { class: "button button--rush", text: card.start, attributes: { type: "button" }, on: { click: onPlay } }),
    ]);
  }

  set best(best: string | undefined) {
    this.#best.hidden = best === undefined;
    this.#best.textContent = best ?? "";
  }
}

export class RunCards {
  readonly #rush: RunCard;
  readonly #derby: RunCard;
  readonly #setup = el("button", { class: "button button--quiet run-cards__setup", attributes: { type: "button", title: text.runs.change } });
  readonly element: HTMLElement;

  constructor({ onRush, onDerby, onRunSetup }: RunHandlers) {
    this.#rush = new RunCard(rush, onRush);
    this.#derby = new RunCard(derby, onDerby);
    this.#setup.addEventListener("click", onRunSetup);
    this.element = el("div", { class: "run-cards" }, [this.#rush.element, this.#derby.element, this.#setup]);
  }

  update({ carId, speed, traffic }: RaceSetup, bests: RunBests): void {
    const names = { car: findCar(carId).name, speed: text.setup.speed[speed].label, traffic: text.saved.traffic[traffic] };
    this.#setup.textContent = fill(text.runs.setup, names);
    this.#rush.best = bests.rush && fill(rush.card.best, { points: bests.rush.points.toLocaleString(), corners: countOf(bests.rush.corners, rush.card.corners) });
    this.#derby.best = bests.derby && fill(derby.card.best, { cars: countOf(bests.derby.cars, derby.card.cars) });
  }
}
