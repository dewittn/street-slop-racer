import tuning from "../../config/derby.json";
import text from "../../config/text/derby.json";
import { AreaScores, type ScoreRecord } from "./area-scores";

export type DerbyBest = { cars: number };
export type DerbyRecord = ScoreRecord<DerbyBest>;

export class DerbyScores extends AreaScores<DerbyBest> {
  constructor(storage: Storage) {
    super(storage, { ...tuning.scores, rankedBy: "cars", fields: ["cars"], problems: text.problems });
  }
}
