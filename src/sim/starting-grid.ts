import race from "../../config/race.json";
import type { HornId } from "../course/horns";
import { wrapRouteS } from "../course/planner";
import type { Route } from "../course/types";
import type { BuildingIndex } from "../world/building-index";
import type { PlacedBuilding } from "../world/city";
import { Autopilot, planSpeeds, type SpeedPlan } from "./autopilot";
import { findCar, rivals, tuneCar } from "./cars";
import { Driver } from "./driver";
import { OpenCourse, type Place } from "./open-course";
import { FreeProgress, OpenProgress } from "./open-progress";
import { Progress, type CourseProgress } from "./progress";
import type { RaceOptions } from "./race";
import { RoadHold } from "./road-hold";
import { RoadLocator } from "./road-locator";
import { Roaming } from "./roaming";
import type { VehicleState } from "./types";

export type Entrant = { name: string; carId: string; horn?: HornId; paint?: string };
export type FieldEntry = { name: string; carId: string; paint: string; skill: number; leans: boolean };
type Lined = { route: Route; s: number; isPlayer: boolean };

const GRID_ROW_M = 7.5;
const GRID_FRONT_M = 5;
const CAR_REACH_M = 2.3;
const PLAYER_SKILL = 0.95;

export class StartingGrid {
  readonly #options: RaceOptions;
  readonly #buildings: BuildingIndex<PlacedBuilding>;
  readonly #locator: RoadLocator;
  readonly #openCourse?: OpenCourse;
  readonly #plans = new Map<Route, SpeedPlan>();

  constructor(options: RaceOptions, buildings: BuildingIndex<PlacedBuilding>) {
    const { city, route, closedEdges } = options;
    this.#options = options;
    this.#buildings = buildings;
    this.#locator = new RoadLocator(city);
    if (route.isOpen && !route.isFree) this.#openCourse = new OpenCourse(city, route, closedEdges);
  }

  lineUp(players: readonly Entrant[]): Driver[] {
    const { setup, route: main, rivalRoutes = [] } = this.#options;
    const field = fieldOf(players, main.isFree ? 0 : setup.rivals);
    const laneOffset = Math.min(2.4, Math.max(1.2, main.gates[0].halfWidth / 2 - 0.6));
    return field.map(({ name, carId, paint, skill, leans }, id) => {
      const isPlayer = id < players.length;
      const slot = isPlayer ? field.length - players.length + id : id - players.length;
      const side = field.length === 1 ? 0 : slot % 2 === 0 ? -laneOffset : laneOffset;
      const route = (!isPlayer && rivalRoutes[id - players.length]) || main;
      const s = route.startS - GRID_FRONT_M - Math.floor(slot / 2) * GRID_ROW_M - (slot % 2) * 2;
      const place = this.#startPlace(route, s, side);
      const autopilot = new Autopilot(route, this.#planFor(route), skill, side * 0.6);
      const trackProgress = (start: VehicleState) => this.#trackProgress({ route, s, isPlayer }, start);
      const roadHold = isPlayer ? new RoadHold(this.#locator) : undefined;
      const spec = tuneCar(findCar(carId), setup.speed);
      return new Driver({ id, name, isPlayer, leans, spec, paint, place, route, autopilot, trackProgress, roadHold }, this.#options.city);
    });
  }

  placeOnRoute(route: Route, s: number, side = 0): Place {
    const { x, z, dirX, dirZ } = route.line.offsetAt(wrapRouteS(route, s), side);
    return { x, z, y: this.#locator.heightOnRoute({ x, z }, route.edgeIds) ?? Infinity, heading: Math.atan2(dirX, -dirZ) };
  }

  #startPlace(route: Route, s: number, side: number): Place {
    const beside = this.placeOnRoute(route, s, side);
    const isClear = this.#buildings.gapFrom(beside, CAR_REACH_M) >= CAR_REACH_M && !this.#buildings.at(beside);
    return isClear ? beside : this.placeOnRoute(route, s);
  }

  #planFor(route: Route): SpeedPlan {
    const known = this.#plans.get(route);
    if (known) return known;
    const plan = planSpeeds(route, (point) => this.#locator.heightOnRoute(point, route.edgeIds) ?? 0, race.speedClasses[this.#options.setup.speed]);
    this.#plans.set(route, plan);
    return plan;
  }

  #trackProgress({ route, s, isPlayer }: Lined, start: VehicleState): CourseProgress {
    const { city, closedEdges } = this.#options;
    if (route.isFree) return new Roaming({ network: city.network, locator: this.#locator, closedEdges }, wrapRouteS(route, s), start);
    const guide = new Progress(route.isRush ? withoutCorners(route) : route, s);
    if (!this.#openCourse) return guide;
    if (isPlayer) return new FreeProgress(this.#openCourse, guide, start);
    return new OpenProgress(this.#openCourse, guide, start, new Set(route.edgeIds));
  }
}

export function fieldOf(players: readonly Entrant[], rivalCount: number): FieldEntry[] {
  const people = players.map(({ name, carId, paint = findCar(carId).paint }) => ({ name, carId, paint, skill: PLAYER_SKILL, leans: false }));
  return [...people, ...rivals.slice(0, rivalCount)];
}

function withoutCorners(route: Route): Route {
  return { ...route, gates: [route.gates[0], route.gates[route.gates.length - 1]] };
}
