import duels from "../../config/duels.json";
import physics from "../../config/physics.json";
import pace from "../../config/rivals.json";
import rules from "../../config/scoring.json";
import type { City } from "../world/city";
import type { Autopilot } from "./autopilot";
import type { CarSpec } from "./cars";
import type { Route } from "../course/types";
import type { Place } from "./open-course";
import type { CourseProgress } from "./progress";
import type { RoadHold } from "./road-hold";
import { Slipstream } from "./slipstream";
import type { Obstacle } from "./traffic";
import type { CourseAlert, DriveInput, Racer, RaceEvent, VehicleState } from "./types";
import { Vehicle } from "./vehicle";

type DriverOptions = {
  id: number;
  name: string;
  isPlayer: boolean;
  leans: boolean;
  spec: CarSpec;
  paint: string;
  place: Place;
  route: Route;
  trackProgress: (start: VehicleState) => CourseProgress;
  autopilot: Autopilot;
  roadHold?: RoadHold;
};

const FOOTING_EVERY_STEPS = 6;
const ROAD_SEARCH_M = 16;
const KERB_M = 3;
const SAME_SPOT_M = 45;
const RESCUE_STEP_M = 14;
const { longDrift } = rules;
const { boosted } = duels.takedown;

export class Driver implements Racer {
  readonly id: number;
  readonly name: string;
  readonly isPlayer: boolean;
  readonly leans: boolean;
  readonly carId: string;
  readonly paint: string;
  readonly car: Vehicle;
  readonly route: Route;
  readonly progress: CourseProgress;
  readonly autopilot: Autopilot;
  readonly lapTimes: number[] = [];
  readonly passedProps = new Set<number>();
  place = 1;
  finishTime?: number;
  driftScore = 0;
  stuckFor = 0;
  sinceCrash = Infinity;
  sinceRespawn = Infinity;
  roadHalfWidth: number;
  readonly #slipstream = new Slipstream();
  #wreckLeft = 0;
  #rescuedAt = -Infinity;
  #rescues = 0;
  #restedAt = { x: Infinity, z: Infinity };
  #driftSeconds = 0;
  #isOnRoad = true;
  readonly #roadHold?: RoadHold;
  #roadHeading?: number;
  #steps: number;

  constructor(options: DriverOptions, city: City) {
    this.id = options.id;
    this.name = options.name;
    this.isPlayer = options.isPlayer;
    this.leans = options.leans;
    this.carId = options.spec.id;
    this.paint = options.paint;
    this.autopilot = options.autopilot;
    this.car = new Vehicle(options.spec, options.place, city.ground);
    this.route = options.route;
    this.#roadHold = options.roadHold;
    this.progress = options.trackProgress(this.car.state);
    this.#steps = options.id;
    this.roadHalfWidth = 5;
  }

  get vehicle(): VehicleState {
    return this.car.state;
  }

  get travelled(): number {
    return this.progress.travelled;
  }

  get distanceLeft(): number {
    return this.progress.distanceLeft;
  }

  get nextGate(): number {
    return this.progress.nextGate;
  }

  get lap(): number {
    return this.progress.lap;
  }

  get isGoingWrongWay(): boolean {
    return this.progress.isGoingWrongWay;
  }

  get isWrecked(): boolean {
    return this.#wreckLeft > 0 || this.isTumbling;
  }

  get isTumbling(): boolean {
    return this.car.isTumbling;
  }

  get courseAlert(): CourseAlert | undefined {
    return this.progress.courseAlert;
  }

  drive(input: DriveInput, city: City, dt: number, events: RaceEvent[]): void {
    if (this.#steps++ % FOOTING_EVERY_STEPS === 0) this.#feelRoad(city);
    const { landedAfter } = this.car.step(input, { ground: city.ground, isOnRoad: this.#isOnRoad, roadHeading: this.#roadHeading }, dt);
    if (landedAfter > rules.minAirSeconds) {
      this.car.addBoost(landedAfter * rules.boostPerAirSecond);
      events.push({ type: "landing", racerId: this.id, airTime: landedAfter, isPlayer: this.isPlayer });
    }
    this.#tickClocks(dt);
    this.#scoreDrift(dt, events);
  }

  draft(leaders: readonly Obstacle[], dt: number, events: RaceEvent[]): void {
    const seconds = this.#slipstream.update(this.vehicle, leaders, dt);
    this.vehicle.slipstream = this.#slipstream.pull * (this.isPlayer ? 1 : duels.slipstream.rivalShare);
    if (seconds !== undefined) events.push({ type: "slingshot", racerId: this.id, seconds, isPlayer: this.isPlayer });
  }

  wreck(impactSpeed: number): void {
    this.#loseControl(physics.wreck.seconds);
    this.car.wreck(impactSpeed);
  }

  flip(impactSpeed: number): void {
    this.#loseControl(boosted.seconds);
    this.car.flip(Math.max(boosted.leastForce, impactSpeed));
  }

  tumble(city: City, dt: number): boolean {
    this.car.tumble(city, dt);
    this.#wreckLeft -= dt;
    this.#tickClocks(dt);
    return this.#wreckLeft <= 0;
  }

  rescueDistance(): number {
    const isSameSpot = Math.abs(this.travelled - this.#rescuedAt) < SAME_SPOT_M;
    this.#rescues = isSameSpot ? this.#rescues + 1 : 0;
    if (!isSameSpot) this.#rescuedAt = this.travelled;
    return this.#rescues * RESCUE_STEP_M;
  }

  noteStuck(isLost: boolean, dt: number): void {
    const { x, z } = this.vehicle;
    const isMoving = Math.hypot(x - this.#restedAt.x, z - this.#restedAt.z) > pace.stuckRadiusM;
    if (isMoving) this.#restedAt = { x, z };
    this.stuckFor = isMoving && !isLost ? 0 : this.stuckFor + dt;
  }

  loseDrift(): void {
    this.driftScore = 0;
    this.#driftSeconds = 0;
    this.vehicle.isDrifting = false;
  }

  moveTo(place: Place, city: City): void {
    Object.assign(this.vehicle, place, { y: city.ground.heightAt(place.x, place.z, place.y) });
    Object.assign(this.vehicle, { vx: 0, vy: 0, vz: 0, yawRate: 0, steer: 0, isGrounded: true, airTime: 0 });
    this.car.settle(city.ground);
    this.loseDrift();
    this.#slipstream.clear();
    this.stuckFor = 0;
    this.sinceRespawn = 0;
    this.#wreckLeft = 0;
  }

  #loseControl(seconds: number): void {
    this.#slipstream.clear();
    this.loseDrift();
    this.#wreckLeft = seconds;
  }

  #tickClocks(dt: number): void {
    this.sinceCrash += dt;
    this.sinceRespawn += dt;
  }

  #feelRoad(city: City): void {
    const hits = city.roads.hitsNear(this.vehicle, ROAD_SEARCH_M);
    this.#isOnRoad = hits.some(({ edge, distance }) => distance <= edge.halfWidth + KERB_M);
    if (hits.length > 0) this.roadHalfWidth = hits[0].edge.halfWidth;
    this.#roadHeading = this.#roadHold?.headingFor(this.vehicle);
  }

  #scoreDrift(dt: number, events: RaceEvent[]): void {
    const { isDrifting, slipAngle } = this.vehicle;
    if (isDrifting) {
      const { scorePerSecond, boostPerSecond, maxAngle } = physics.drift;
      const depth = Math.min(1, Math.abs(slipAngle) / maxAngle) * Math.min(1.5, this.car.speed / rules.driftFullSpeed);
      this.#driftSeconds += dt;
      const worth = depth * (this.#driftSeconds > longDrift.fullPaySeconds ? longDrift.payAfter : 1);
      this.driftScore += worth * scorePerSecond * dt;
      if (!this.courseAlert) this.car.addBoost(worth * boostPerSecond * dt);
      return;
    }
    if (this.driftScore > rules.minDriftScore) {
      if (this.isPlayer) events.push({ type: "drift-end", score: Math.round(this.driftScore), seconds: this.#driftSeconds });
    }
    this.driftScore = 0;
    this.#driftSeconds = 0;
  }
}
