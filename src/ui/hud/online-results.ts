import text from "../../../config/text/online.json";
import raceText from "../../../config/text/race.json";
import rushText from "../../../config/text/rush.json";
import type { RunView } from "../../sim/timed-run";
import type { ScoredRaceView } from "../../sim/types";
import { el, fill } from "../dom";
import { ordinal } from "./format";
import { button, dialog, placings } from "./overlays";
import { styleSummary } from "./style-summary";
import { TALLIES, type Tally } from "./tallies";

export type AgainActions = { onAgain: () => void; onSameCorners: () => void };
type Actions = { again?: AgainActions; onQuit: () => void };

const { results } = text;

export class OnlineResults {
  readonly element: HTMLElement;
  readonly #title = el("h2", { class: "hud-dialog-title" });
  readonly #table = el("div");
  readonly #note = el("p", { class: "hud-dialog-note", attributes: { role: "status" } });
  readonly #quit: HTMLButtonElement;
  readonly #isHost: boolean;
  readonly #tally: Tally;
  readonly #isRush: boolean;
  #shown = "";

  constructor(view: ScoredRaceView & { run?: RunView }, { again, onQuit }: Actions) {
    this.#isHost = again !== undefined;
    this.#isRush = view.run?.game === "rush";
    this.#tally = TALLIES[view.run?.game ?? "race"];
    this.#quit = button("", onQuit, { "data-menu-back": "" });
    this.element = dialog("hud-results", raceText.results.title, [
      this.#title,
      el("div", { class: "hud-result-time" }, [el("span", { text: this.#tally.headline(view.player) })]),
      this.#table,
      styleSummary(view.style, true),
      this.#note,
      el("div", { class: "hud-actions" }, [...(again ? this.#againButtons(again) : []), this.#quit]),
    ]);
    this.update(view);
  }

  update({ player, racers }: Pick<ScoredRaceView, "player" | "racers">): void {
    const signature = racers.map(({ place, finishTime, score }) => `${place} ${finishTime} ${score}`).join();
    if (signature === this.#shown) return;
    this.#shown = signature;
    const isOver = racers.every(({ finishTime }) => finishTime !== undefined);
    const title = this.#isRush && !isOver ? results.soFar : raceText.results.placed;
    this.#title.textContent = fill(title, { place: ordinal(player.place) });
    this.#table.replaceChildren(placings(racers, this.#tally));
    this.#note.textContent = this.#isHost ? results.hostNote : results.guestNote;
    this.#note.hidden = this.#isHost && isOver;
    this.#quit.textContent = this.#isHost ? (isOver ? results.toMap : results.endRace) : results.toLobby;
  }

  #againButtons({ onAgain, onSameCorners }: AgainActions): HTMLButtonElement[] {
    const again = button(this.#tally.again, onAgain, { class: "is-primary" });
    return this.#isRush ? [again, button(rushText.results.same, onSameCorners)] : [again];
  }
}
