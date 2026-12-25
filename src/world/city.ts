import type { Area, Point } from "../geo/projection";
import type { SpatialGrid } from "../geo/spatial-grid";
import type { Barriers } from "./barriers";
import type { Building } from "./buildings";
import type { CityProps } from "./city-props";
import type { Drives } from "./drives";
import type { Ground } from "./ground";
import type { LandCover } from "./land-cover";
import type { Landscape, Surface } from "./landscape";
import type { Parking } from "./parked-cars";
import type { Path } from "./paths";
import type { RoadNetwork } from "./road-network";
import type { RoadIndex } from "./road-index";
import type { SignalPhase, SignalPlan } from "./signals";
import type { SurveySource } from "./survey-sources";
import type { TreeSurvey } from "./tree-survey";

export type DrivingSide = "left" | "right";
export type CitySurvey = { trees?: TreeSurvey; greenness?: Uint8Array };

export type WallKind = "building" | "edge" | "rail" | "closure";
export type Wall = { a: Point; b: Point; minY: number; maxY: number; kind: WallKind };

export type PlacedBuilding = Building & { floorY: number; baseY: number; topY: number };

export type Habitat = "street" | "yard" | "park" | "wood";
export type TreeSize = { heightM: number; crownM: number };
export type PropKind = "tree" | "lamp" | "signal";
export type Prop = Point & {
  id: number;
  kind: PropKind;
  y: number;
  heading: number;
  scale: number;
  radius: number;
  habitat?: Habitat;
  size?: TreeSize;
  signal?: { nodeId: number; phase: SignalPhase };
};

export type City = {
  area: Area;
  half: number;
  network: RoadNetwork;
  roads: RoadIndex;
  paths: readonly Path[];
  drives: Drives;
  ground: Ground;
  buildings: PlacedBuilding[];
  hasSurroundings: boolean;
  surveyed: SurveySource[];
  landscape: Landscape;
  waterLevels: Map<Surface, number>;
  barriers: Barriers;
  walls: SpatialGrid<Wall>;
  cover: LandCover;
  props: CityProps;
  parked: Parking;
  signals: SignalPlan;
  drivingSide: DrivingSide;
};
