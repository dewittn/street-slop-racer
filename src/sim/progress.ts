import { wrapRouteS } from "../course/planner";
import type { Gate, Route } from "../course/types";
import type { Point } from "../geo/projection";
import { CourseWatch } from "./course-watch";
import type { Place } from "./open-course";
import type { CourseAlert, VehicleState } from "./types";

export type ProgressNews = { gate?: { index: number; total: number }; lapFinished?: boolean; raceFinished?: boolean };

const SEARCH_BACK_M = 30;
const SEARCH_AHEAD_M = 50;
const GATE_REACH_M = 14;
const GATE_SIDE_MARGIN_M = 5;
const WRONG_WAY_SPEED = 7;
const WRONG_WAY_SECONDS = 1;
const NEAR_ROUTE_M = 25;

export interface CourseProgress {
  readonly lap: number;
  readonly nextGate: number;
  readonly isFinished: boolean;
  readonly isGoingWrongWay: boolean;
  readonly courseAlert: CourseAlert | undefined;
  readonly routeS: number;
  readonly travelled: number;
  readonly distanceLeft: number;
  readonly distanceFromRoute: number;
  respawnPlace(): Place | undefined;
  roadDirection(vehicle: VehicleState): Point;
  update(vehicle: VehicleState, dt: number): ProgressNews;
}

export class Progress implements CourseProgress {
  readonly #route: Route;
  readonly #watch = new CourseWatch();
  #position: number;
  #wrongWayFor = 0;
  lap = 1;
  nextGate = 1;
  isFinished = false;
  distanceFromRoute = 0;

  constructor(route: Route, startPosition: number) {
    this.#route = route;
    this.#position = startPosition;
  }

  get routeS(): number {
    return wrapRouteS(this.#route, this.#position);
  }

  get travelled(): number {
    return this.#position - this.#route.startS;
  }

  get distanceLeft(): number {
    return Math.max(0, this.#route.raceLength - this.travelled);
  }

  get isGoingWrongWay(): boolean {
    return this.#wrongWayFor > WRONG_WAY_SECONDS;
  }

  get courseAlert(): CourseAlert | undefined {
    return this.#watch.alert;
  }

  respawnPlace(): Place | undefined {
    return undefined;
  }

  roadDirection(): Point {
    const { dirX: x, dirZ: z } = this.#route.line.at(this.routeS);
    return { x, z };
  }

  update(vehicle: VehicleState, dt: number): ProgressNews {
    this.#trackPosition(vehicle, dt);
    if (this.isFinished || this.#route.isRush) return {};
    const gate = this.#route.gates[this.nextGate];
    if (!hasPassed(gate, vehicle)) return {};
    return this.#passGate(gate);
  }

  #trackPosition(vehicle: VehicleState, dt: number): void {
    const { line } = this.#route;
    const center = this.routeS;
    const from = Math.max(0, center - SEARCH_BACK_M);
    const to = Math.min(line.length, center + SEARCH_AHEAD_M);
    let best = { ...line.nearest(vehicle, from, to), shift: 0 };
    if (this.#route.isCircuit) {
      if (center + SEARCH_AHEAD_M > line.length) best = this.#closer(best, vehicle, 0, center + SEARCH_AHEAD_M - line.length, line.length);
      if (center < SEARCH_BACK_M) best = this.#closer(best, vehicle, line.length + center - SEARCH_BACK_M, line.length, -line.length);
    }
    this.distanceFromRoute = best.distance;
    const isNearRoute = best.distance < NEAR_ROUTE_M;
    if (isNearRoute) this.#position = this.#position - center + best.s + best.shift;
    this.#watchCourse(vehicle, isNearRoute, dt);
    this.#position = Math.min(this.#position, this.#nextGatePosition());

    const along = vehicle.vx * best.point.dirX + vehicle.vz * best.point.dirZ;
    const isBackwards = along < -WRONG_WAY_SPEED && isNearRoute;
    this.#wrongWayFor = isBackwards ? this.#wrongWayFor + dt : 0;
  }

  #closer(best: ReturnType<Route["line"]["nearest"]> & { shift: number }, vehicle: VehicleState, from: number, to: number, shift: number) {
    const other = this.#route.line.nearest(vehicle, from, to);
    return other.distance < best.distance ? { ...other, shift } : best;
  }

  #watchCourse(car: VehicleState, isNearRoute: boolean, dt: number): void {
    if (this.isFinished) return;
    const metresPastGate = this.#position - this.#nextGatePosition();
    this.#watch.update({ car, gate: this.#route.gates[this.nextGate], isNearRoute, metresPastGate }, dt);
  }

  #nextGatePosition(): number {
    if (this.isFinished) return Infinity;
    return this.#route.gates[this.nextGate].s + (this.lap - 1) * this.#route.lapLength + 1;
  }

  #passGate(gate: Gate): ProgressNews {
    const { gates, laps } = this.#route;
    this.#watch.clear();
    const news: ProgressNews = { gate: { index: this.nextGate, total: gates.length - 1 } };
    this.#position = Math.max(this.#position, gate.s + (this.lap - 1) * this.#route.lapLength);
    if (gate.kind !== "finish") {
      this.nextGate++;
      return news;
    }
    news.lapFinished = true;
    if (this.lap >= laps) {
      this.isFinished = true;
      news.raceFinished = true;
      return news;
    }
    this.lap++;
    this.nextGate = 1;
    return news;
  }
}

function hasPassed(gate: Gate, { x, z }: VehicleState): boolean {
  const along = (x - gate.x) * gate.dirX + (z - gate.z) * gate.dirZ;
  if (along < 0 || along > GATE_REACH_M) return false;
  const side = Math.abs((x - gate.x) * -gate.dirZ + (z - gate.z) * gate.dirX);
  return side < gate.halfWidth + GATE_SIDE_MARGIN_M;
}
