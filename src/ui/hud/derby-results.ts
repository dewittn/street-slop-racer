import text from "../../../config/text/derby.json";
import race from "../../../config/text/race.json";
import type { DerbyRecord } from "../../course/derby-scores";
import { formatDistance, type Units } from "../../settings/units";
import type { DerbyScore } from "../../sim/derby-run";
import type { StyleView } from "../../sim/types";
import { fill } from "../dom";
import { countOf } from "../map/format";
import { formatScore } from "./chain-panel";
import { runResults } from "./run-results";

type Options = { score: Readonly<DerbyScore>; style: StyleView; record?: DerbyRecord; units: Units };
type Actions = { onRestart?: () => void; onReplay?: () => void; onQuit: () => void };

const { results, card } = text;

export function derbyResults({ score, style, record, units }: Options, actions: Actions): HTMLElement {
  const summary = {
    label: results.title,
    heading: results.title,
    score: countOf(score.cars, card.cars),
    best: record && record.best.cars > 0 ? fill(results.best, { cars: countOf(record.best.cars, card.cars) }) : undefined,
    isNewBest: record?.isNew ?? false,
    facts: [
      [results.bestChain, fill(race.style.multiplier, { n: style.bestChain })],
      [results.styleScore, formatScore(style.score)],
      [results.distance, formatDistance(score.metres, units)],
    ] as const,
  };
  return runResults(summary, { ...actions, again: results.again });
}
