import type { Racer } from "../../sim/types";
import { el } from "../dom";
import { standings } from "./overlays";

type Entry = Pick<Racer, "name" | "place" | "score" | "isPlayer">;

export class ScoreBoard {
  readonly element = el("ol", { class: "hud-corner hud-scores" });
  #shown = "";

  update(racers: readonly Racer[]): void {
    const signature = racers.map(({ place, score }) => `${place} ${score}`).join();
    if (signature === this.#shown) return;
    this.#shown = signature;
    this.element.replaceChildren(...standings(racers).map(scoreRow));
  }
}

function scoreRow({ name, place, score, isPlayer }: Entry): HTMLElement {
  return el("li", { class: isPlayer ? "is-player" : "" }, [
    el("span", { text: String(place) }),
    el("span", { class: "hud-scores__name", text: name }),
    el("b", { text: score.toLocaleString() }),
  ]);
}
