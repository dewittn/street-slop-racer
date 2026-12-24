import race from "../../config/race.json";
import type { Point } from "../geo/projection";
import type { RoadEdge } from "../world/road-network";
import type { OpenCourse, Place } from "./open-course";
import type { CourseProgress, Progress, ProgressNews } from "./progress";
import type { RoadSpot } from "./road-locator";
import { roadUnder } from "./street-guide";
import type { CourseAlert, VehicleState } from "./types";

const ON_ROAD_M = 3;

export class OpenProgress implements CourseProgress {
  readonly lap = 1;
  readonly isGoingWrongWay = false;
  protected readonly course: OpenCourse;
  protected readonly guide: Progress;
  protected lastSpot?: RoadSpot;
  #distanceLeft: number;
  readonly #routeEdges?: ReadonlySet<number>;
  #currentEdge?: RoadEdge;

  constructor(course: OpenCourse, guide: Progress, start: VehicleState, routeEdges?: ReadonlySet<number>) {
    this.course = course;
    this.guide = guide;
    this.#routeEdges = routeEdges;
    this.#distanceLeft = course.raceLength;
    this.#measure(start, 1);
  }

  get nextGate(): number {
    return this.guide.nextGate;
  }

  get isFinished(): boolean {
    return this.guide.isFinished;
  }

  get routeS(): number {
    return this.guide.routeS;
  }

  get distanceFromRoute(): number {
    return this.guide.distanceFromRoute;
  }

  get courseAlert(): CourseAlert | undefined {
    return undefined;
  }

  get distanceLeft(): number {
    return this.isFinished ? 0 : this.#distanceLeft;
  }

  get travelled(): number {
    return this.course.raceLength - this.distanceLeft;
  }

  respawnPlace(): Place | undefined {
    return undefined;
  }

  roadDirection({ heading }: VehicleState): Point {
    const spot = this.#routeEdges ? undefined : this.lastSpot;
    return (spot && roadUnder([spot], heading)) ?? this.guide.roadDirection();
  }

  update(vehicle: VehicleState, dt: number): ProgressNews {
    const news = this.passGates(vehicle, dt);
    this.#measure(vehicle, this.nextGate);
    return news;
  }

  protected passGates(vehicle: VehicleState, dt: number): ProgressNews {
    return this.guide.update(vehicle, dt);
  }

  #measure(vehicle: VehicleState, nextGate: number): void {
    const spot = this.course.locate(vehicle, nextGate, { current: this.#currentEdge, routeEdges: this.#routeEdges });
    if (!spot) return;
    this.#currentEdge = spot.edge;
    if (vehicle.isGrounded && spot.gap < ON_ROAD_M) this.lastSpot = spot;
    const distance = this.course.distanceLeft(spot, nextGate);
    if (Number.isFinite(distance)) this.#distanceLeft = distance;
  }
}

export class FreeProgress extends OpenProgress {
  #nextGate = 1;
  #isFinished = false;
  #alertSeconds = 0;

  override get nextGate(): number {
    return this.#nextGate;
  }

  override get isFinished(): boolean {
    return this.#isFinished;
  }

  override get courseAlert(): CourseAlert | undefined {
    return this.#alertSeconds > 0 ? "missed-gate" : undefined;
  }

  override respawnPlace(): Place | undefined {
    return this.lastSpot && this.course.placeFacingGate(this.lastSpot, this.#nextGate);
  }

  protected override passGates(vehicle: VehicleState, dt: number): ProgressNews {
    this.guide.update(vehicle, dt);
    this.#watchLaterGates(vehicle, dt);
    if (this.#isFinished || !this.course.isAtGate(this.#nextGate, vehicle)) return {};
    this.#alertSeconds = 0;
    const gate = { index: this.#nextGate, total: this.course.finishGate };
    if (this.#nextGate < this.course.finishGate) {
      this.#nextGate++;
      return { gate };
    }
    this.#isFinished = true;
    return { gate, lapFinished: true, raceFinished: true };
  }

  #watchLaterGates(vehicle: VehicleState, dt: number): void {
    this.#alertSeconds = Math.max(0, this.#alertSeconds - dt);
    if (this.#isFinished || this.course.isRush) return;
    for (let gate = this.#nextGate + 1; gate <= this.course.finishGate; gate++) {
      if (this.course.isAtGate(gate, vehicle)) this.#alertSeconds = race.courseAlert.openSeconds;
    }
  }
}
