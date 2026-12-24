import tuning from "../../config/rush.json";
import text from "../../config/text/rush.json";
import { AreaScores, type ScoreRecord } from "./area-scores";

export type RushBest = { points: number; corners: number };
export type RushRecord = ScoreRecord<RushBest>;

export class RushScores extends AreaScores<RushBest> {
  constructor(storage: Storage) {
    super(storage, { ...tuning.scores, rankedBy: "points", fields: ["points", "corners"], problems: text.problems });
  }
}
