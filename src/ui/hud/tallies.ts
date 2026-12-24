import derby from "../../../config/text/derby.json";
import race from "../../../config/text/race.json";
import rush from "../../../config/text/rush.json";
import type { RunView } from "../../sim/timed-run";
import type { Racer } from "../../sim/types";
import { fill } from "../dom";
import { countOf } from "../map/format";
import { formatTime } from "./format";

type Result = Pick<Racer, "finishTime" | "score">;
export type Tally = { column: string; again: string; result: (racer: Result) => string; headline: (racer: Result) => string };
export type TallyId = "race" | RunView["game"];

const raceTime = ({ finishTime }: Result): string => (finishTime === undefined ? race.results.racing : formatTime(finishTime));

export const TALLIES: Readonly<Record<TallyId, Tally>> = {
  race: { column: race.results.time, again: race.results.restart, result: raceTime, headline: raceTime },
  derby: {
    column: derby.hud.cars,
    again: derby.results.again,
    result: ({ score }) => String(score),
    headline: ({ score }) => countOf(score, derby.card.cars),
  },
  rush: {
    column: rush.hud.points,
    again: rush.results.again,
    result: ({ score }) => score.toLocaleString(),
    headline: ({ score }) => fill(rush.results.points, { points: score.toLocaleString() }),
  },
};
