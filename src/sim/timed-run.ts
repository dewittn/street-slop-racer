import type { RaceRequest } from "../course/types";
import { DerbyRun, type DerbyScore } from "./derby-run";
import type { RunClock } from "./run-clock";
import { RushRun, type RushScore } from "./rush-run";

export type TimedRun = RushRun | DerbyRun;
export type ClockView = Pick<RunClock, "secondsLeft" | "isLow">;
export type RushView = { game: "rush"; clock: ClockView; score: Readonly<RushScore>; multiplier: number };
export type DerbyView = { game: "derby"; clock: ClockView; score: Readonly<DerbyScore> };
export type RunView = RushView | DerbyView;

export function timedRunFor({ route, rush, setup }: Pick<RaceRequest, "route" | "rush" | "setup">): TimedRun | undefined {
  if (rush) return new RushRun(rush, setup.speed);
  return route.isDerby ? new DerbyRun() : undefined;
}

export function viewOf(run: TimedRun): RunView {
  const { secondsLeft, isLow } = run.clock;
  const clock = { secondsLeft, isLow };
  if (run.game === "derby") return { game: run.game, clock, score: { ...run.score } };
  return { game: run.game, clock, score: { ...run.score }, multiplier: run.multiplier };
}

export function pointsOf(run: RunView): number {
  return run.game === "rush" ? run.score.points : run.score.cars;
}
