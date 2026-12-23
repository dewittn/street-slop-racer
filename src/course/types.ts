import type { Polyline } from "../geo/polyline";
import type { Area, Point } from "../geo/projection";
import type { RoadNetwork } from "../world/road-network";
import type { TimeOfDay } from "./time-of-day";

export type Anchor = Point & { edgeId: number; s: number };

export type CourseDraft = {
  isCircuit: boolean;
  isOpen: boolean;
  usesStops: boolean;
  laps: number;
  start?: Anchor;
  finish?: Anchor;
  stops: Anchor[];
  closedEdges: Set<number>;
};

export type GateKind = "start" | "checkpoint" | "finish";
export type Gate = Point & { s: number; dirX: number; dirZ: number; halfWidth: number; kind: GateKind; edgeId: number };
export type Turn = Point & { s: number; dirX: number; dirZ: number; direction: "left" | "right"; angle: number };

export type Route = {
  line: Polyline;
  isCircuit: boolean;
  isOpen: boolean;
  laps: number;
  startS: number;
  lapLength: number;
  raceLength: number;
  gates: Gate[];
  turns: Turn[];
  edgeIds: number[];
};

export type RouteProblem = "needs-start" | "needs-finish" | "needs-stop" | "no-path" | "too-short";
export type RoutePlan = { route: Route; problem?: undefined } | { route?: undefined; problem: RouteProblem };

export type TrafficLevel = "none" | "light" | "heavy";
export type SpeedClass = "street" | "fast" | "extreme";
export type RaceRules = "route" | "open" | "direct";
export type RaceSetup = { traffic: TrafficLevel; speed: SpeedClass; rivals: number; carId: string; timeOfDay?: TimeOfDay };

export type RaceRequest = {
  area: Area;
  network: RoadNetwork;
  draft: CourseDraft;
  route: Route;
  rules: RaceRules;
  setup: RaceSetup;
  courseId?: string;
  courseName: string;
};
