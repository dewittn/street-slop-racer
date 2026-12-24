import type { Polyline } from "../geo/polyline";
import type { LegShape } from "./rush-clock";
import type { Area, Point } from "../geo/projection";
import type { RoadNetwork } from "../world/road-network";
import type { HornId } from "./horns";
import type { TimeOfDay } from "./time-of-day";

export type Anchor = Point & { edgeId: number; s: number };
export type Heading = 1 | -1;

export type CourseDraft = {
  isCircuit: boolean;
  isOpen: boolean;
  isFree?: boolean;
  usesStops: boolean;
  laps: number;
  start?: Anchor;
  startHeading?: Heading;
  finish?: Anchor;
  stops: Anchor[];
  closedEdges: Set<number>;
};

export type GateKind = "start" | "checkpoint" | "finish";
export type Corner = { streets: readonly [string, string]; reachM: number };
export type Gate = Point & { s: number; dirX: number; dirZ: number; halfWidth: number; kind: GateKind; edgeId: number; corner?: Corner };
export type Turn = Point & { s: number; dirX: number; dirZ: number; direction: "left" | "right"; angle: number };

export type Route = {
  line: Polyline;
  isCircuit: boolean;
  isOpen: boolean;
  isRush?: boolean;
  isFree?: boolean;
  isDerby?: boolean;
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
export type RaceSetup = { traffic: TrafficLevel; speed: SpeedClass; rivals: number; carId: string; timeOfDay?: TimeOfDay; horn?: HornId };

export type RushLeg = LegShape & { seconds: number };
export type RushPlan = { seed: number; legs: RushLeg[] };

export type RunId = "rush" | "derby" | "free";
export type GameId = "race" | RunId;
export type RunChoice = { area: Area; network: RoadNetwork; setup: RaceSetup; closedEdges: ReadonlySet<number>; start?: Anchor; startHeading?: Heading };

export type RaceRequest = {
  area: Area;
  network: RoadNetwork;
  draft: CourseDraft;
  route: Route;
  rules: RaceRules;
  setup: RaceSetup;
  courseId?: string;
  courseName: string;
  rush?: RushPlan;
};
