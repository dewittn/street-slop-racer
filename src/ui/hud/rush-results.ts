import text from "../../../config/text/rush.json";
import type { RushRecord } from "../../course/rush-scores";
import { formatDistance, type Units } from "../../settings/units";
import type { RushScore } from "../../sim/rush-run";
import { fill } from "../dom";
import { formatTime } from "./format";
import { button } from "./overlays";
import { runResults } from "./run-results";

type Options = { score: Readonly<RushScore>; isCleared: boolean; record?: RushRecord; units: Units };
type Actions = { onRestart?: () => void; onSameCorners: () => void; onReplay?: () => void; onQuit: () => void };

const { results } = text;

export function rushResults({ score, isCleared, record, units }: Options, { onSameCorners, ...actions }: Actions): HTMLElement {
  const best = record && record.best.points > 0 ? fill(results.best, { points: record.best.points.toLocaleString() }) : undefined;
  const summary = {
    label: results.title,
    heading: isCleared ? results.cleared : results.title,
    score: fill(results.points, { points: score.points.toLocaleString() }),
    best,
    isNewBest: record?.isNew ?? false,
    facts: [
      [results.corners, String(score.corners)],
      [results.distance, formatDistance(score.metres, units)],
      [results.time, formatTime(score.seconds)],
    ] as const,
  };
  return runResults(summary, { ...actions, again: results.again, extra: button(results.same, onSameCorners) });
}
