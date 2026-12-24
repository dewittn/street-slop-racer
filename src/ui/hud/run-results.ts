import race from "../../../config/text/race.json";
import { el } from "../dom";
import { button, dialog } from "./overlays";

export type RunSummary = { label: string; heading: string; score: string; best?: string; isNewBest: boolean; facts: readonly (readonly [label: string, value: string])[] };
export type RunActions = { again: string; onRestart?: () => void; extra?: HTMLButtonElement; onReplay?: () => void; onQuit: () => void };

export function runResults({ label, heading, score, best, isNewBest, facts }: RunSummary, { again, onRestart, extra, onReplay, onQuit }: RunActions): HTMLElement {
  return dialog("hud-results", label, [
    el("h2", { class: "hud-dialog-title", text: heading }),
    el("div", { class: "hud-result-time" }, [
      el("span", { text: score }),
      ...(isNewBest ? [el("strong", { class: "hud-new-best", text: race.results.newBest })] : []),
      ...(best && !isNewBest ? [el("small", { text: best })] : []),
    ]),
    el(
      "dl",
      { class: "rush-tally" },
      facts.map(([name, value]) => el("div", {}, [el("dt", { class: "hud-label", text: name }), el("dd", { text: value })])),
    ),
    el("div", { class: "hud-actions" }, [
      ...(onRestart ? [button(again, onRestart, { class: "is-primary" })] : []),
      ...(extra ? [extra] : []),
      ...(onReplay ? [button(race.results.replay, onReplay)] : []),
      button(race.results.quit, onQuit, { "data-menu-back": "" }),
    ]),
  ]);
}
