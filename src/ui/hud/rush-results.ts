import text from "../../../config/text/rush.json";
import race from "../../../config/text/race.json";
import type { RushBest } from "../../course/rush-scores";
import { formatDistance, type Units } from "../../settings/units";
import type { RushScore } from "../../sim/rush-run";
import { el, fill } from "../dom";
import { formatTime } from "./format";
import { button, dialog } from "./overlays";

export type RushRecord = { best: RushBest; isNew: boolean };
type Options = { score: Readonly<RushScore>; isCleared: boolean; record?: RushRecord; units: Units };
type Actions = { onRestart: () => void; onSameCorners: () => void; onReplay?: () => void; onQuit: () => void };

const { results } = text;

export function rushResults({ score, isCleared, record, units }: Options, { onRestart, onSameCorners, onReplay, onQuit }: Actions): HTMLElement {
  const rows = [
    [results.corners, String(score.corners)],
    [results.distance, formatDistance(score.metres, units)],
    [results.time, formatTime(score.seconds)],
  ];
  return dialog("hud-results", results.title, [
    el("h2", { class: "hud-dialog-title", text: isCleared ? results.cleared : results.title }),
    el("div", { class: "hud-result-time" }, [
      el("span", { text: fill(results.points, { points: score.points.toLocaleString() }) }),
      ...recordBadge(record),
    ]),
    el(
      "dl",
      { class: "rush-tally" },
      rows.map(([label, value]) => el("div", {}, [el("dt", { class: "hud-label", text: label }), el("dd", { text: value })])),
    ),
    el("div", { class: "hud-actions" }, [
      button(results.again, onRestart, { class: "is-primary" }),
      button(results.same, onSameCorners),
      ...(onReplay ? [button(race.results.replay, onReplay)] : []),
      button(race.results.quit, onQuit, { "data-menu-back": "" }),
    ]),
  ]);
}

function recordBadge(record: RushRecord | undefined): HTMLElement[] {
  if (!record || record.best.points === 0) return [];
  if (record.isNew) return [el("strong", { class: "hud-new-best", text: results.newBest })];
  return [el("small", { text: fill(results.best, { points: record.best.points.toLocaleString() }) })];
}
