import text from "../../../config/text/online.json";
import raceText from "../../../config/text/race.json";
import type { ScoredRaceView } from "../../sim/types";
import { el, fill } from "../dom";
import { formatTime, ordinal } from "./format";
import { button, dialog, placings } from "./overlays";
import { styleSummary } from "./style-summary";

type Actions = { onAgain?: () => void; onQuit: () => void };

const { results } = text;

export class OnlineResults {
  readonly element: HTMLElement;
  readonly #title = el("h2", { class: "hud-dialog-title" });
  readonly #table = el("div");
  readonly #note = el("p", { class: "hud-dialog-note", attributes: { role: "status" } });
  readonly #quit: HTMLButtonElement;
  readonly #isHost: boolean;
  #shown = "";

  constructor(view: ScoredRaceView, { onAgain, onQuit }: Actions) {
    this.#isHost = onAgain !== undefined;
    this.#quit = button("", onQuit, { "data-menu-back": "" });
    this.element = dialog("hud-results", raceText.results.title, [
      this.#title,
      el("div", { class: "hud-result-time" }, [el("span", { text: formatTime(view.player.finishTime ?? view.time) })]),
      this.#table,
      styleSummary(view.style, true),
      this.#note,
      el("div", { class: "hud-actions" }, [...(onAgain ? [button(raceText.results.restart, onAgain, { class: "is-primary" })] : []), this.#quit]),
    ]);
    this.update(view);
  }

  update({ player, racers }: Pick<ScoredRaceView, "player" | "racers">): void {
    const signature = racers.map(({ place, finishTime }) => `${place} ${finishTime}`).join();
    if (signature === this.#shown) return;
    this.#shown = signature;
    const isOver = racers.every(({ finishTime }) => finishTime !== undefined);
    this.#title.textContent = fill(raceText.results.placed, { place: ordinal(player.place) });
    this.#table.replaceChildren(placings(racers, false));
    this.#note.textContent = this.#isHost ? text.results.hostNote : text.results.guestNote;
    this.#note.hidden = this.#isHost && isOver;
    this.#quit.textContent = this.#isHost ? (isOver ? results.toMap : results.endRace) : results.toLobby;
  }
}
