import derby from "../../../config/text/derby.json";
import text from "../../../config/text/map.json";
import rush from "../../../config/text/rush.json";
import type { CourseStore } from "../../course/course-store";
import type { DerbyScores } from "../../course/derby-scores";
import type { RushScores } from "../../course/rush-scores";
import type { RaceSetup } from "../../course/types";
import { fill } from "../dom";
import type { CourseSession } from "./course-session";
import { countOf, formatTime } from "./format";
import type { GameId } from "./games";

export type Scores = { store: CourseStore; rushScores: RushScores; derbyScores: DerbyScores };
type Describe = (session: CourseSession, setup: RaceSetup, scores: Scores) => string | undefined;

const LINES: Record<GameId, Describe> = {
  race: ({ savedId, editor }, setup, { store }) => {
    const seconds = savedId && store.bestTime(savedId, setup, editor.rules);
    return seconds ? fill(text.setup.best, { time: formatTime(seconds) }) : undefined;
  },
  rush: ({ area }, setup, { rushScores }) => {
    const best = rushScores.best(area, setup);
    return best && fill(rush.card.best, { points: best.points.toLocaleString(), corners: countOf(best.corners, rush.card.corners) });
  },
  derby: ({ area }, setup, { derbyScores }) => {
    const best = derbyScores.best(area, setup);
    return best && fill(derby.card.best, { cars: countOf(best.cars, derby.card.cars) });
  },
  free: () => undefined,
};

export function bestLine(gameId: GameId, session: CourseSession, setup: RaceSetup, scores: Scores): string | undefined {
  return LINES[gameId](session, setup, scores);
}
