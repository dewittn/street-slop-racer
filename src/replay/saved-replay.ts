import type { RaceRequest, RaceSetup, Route } from "../course/types";
import type { Area, Point } from "../geo/projection";
import { Polyline } from "../geo/polyline";
import { PARKING_VERSION } from "../world/parked-cars";
import type { SurveySource } from "../world/survey-sources";

export type ReplayResult =
  | { game: "race"; seconds: number; place: number; racers: number }
  | { game: "rush"; points: number; corners: number }
  | { game: "derby"; cars: number };
export type ReplayStage = { route: Omit<Route, "line"> & { points: readonly Point[] }; closedEdges: number[]; surveyed?: SurveySource[]; parking?: number };
export type ReplayDetails = { name: string; area: Area; areaName?: string; setup: RaceSetup; result: ReplayResult; stage: ReplayStage };
export type SavedReplay = ReplayDetails & { id: string; savedAt: string };

export function stageOf({ route: { line, ...route }, draft }: Pick<RaceRequest, "route" | "draft">, surveyed: readonly SurveySource[]): ReplayStage {
  return { route: { ...route, points: line.points }, closedEdges: [...draft.closedEdges], surveyed: [...surveyed], parking: PARKING_VERSION };
}

export function routeOn({ route: { points, ...route } }: ReplayStage): Route {
  return { ...route, line: new Polyline(points) };
}
