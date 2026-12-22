import settings from "../../config/traffic.json";
import race from "../../config/race.json";
import type { TrafficLevel } from "../course/types";
import type { Point } from "../geo/projection";
import { createRandom, pick, type Random } from "../geo/random";
import type { City } from "../world/city";
import type { RoadEdge } from "../world/road-network";
import { phaseFor, signalColour } from "../world/signals";
import { TrafficDriver } from "./traffic-driver";
import { LaneMap } from "./traffic-lanes";
import type { TrafficKind } from "./types";

export type Obstacle = Point & { y: number; heading: number; vx: number; vz: number };

type Viewer = Point & { heading: number };

const REFRESH_SECONDS = 0.5;
const SPAWN_TRIES = 12;
const VIEW_COSINE = 0.4;
const SEED = 7307;
const YIELD_WITHIN_M = 16;

export class Traffic {
  readonly cars: TrafficDriver[] = [];
  readonly #city: City;
  readonly #lanes: LaneMap;
  readonly #level: { carsPerKm: number; maxCars: number };
  readonly #random: Random = createRandom(SEED);
  readonly #junctionHolders = new Map<number, number>();
  #nextId = 0;
  #sinceRefresh = 0;

  constructor(city: City, level: TrafficLevel, closedEdges: ReadonlySet<number>, viewer: Viewer) {
    this.#city = city;
    this.#lanes = new LaneMap(city.network, city.drivingSide, closedEdges);
    this.#level = race.traffic[level];
    this.#refill(viewer, true);
  }

  update(dt: number, worldTime: number, viewer: Viewer, racers: readonly Obstacle[]): void {
    if (this.#level.maxCars === 0) return;
    this.#sinceRefresh += dt;
    if (this.#sinceRefresh > REFRESH_SECONDS) {
      this.#sinceRefresh = 0;
      this.#dropFarCars(viewer);
      this.#refill(viewer, false);
    }
    const obstacles: Obstacle[] = [...this.cars, ...racers];
    for (const car of this.cars) this.#updateCar(car, dt, worldTime, obstacles);
  }

  #updateCar(car: TrafficDriver, dt: number, worldTime: number, obstacles: Obstacle[]): void {
    if (car.isWrecked) {
      car.slide(dt, this.#city);
      return;
    }
    const previousNode = car.leg.nodeId;
    const mustStop = this.#mustStop(car, worldTime);
    car.drive(dt, obstacles, mustStop, this.#city.ground, this.#lanes, this.#random);
    if (car.leg.nodeId !== previousNode || car.hasLeft) this.#release(previousNode, car.id);
  }

  #mustStop(car: TrafficDriver, worldTime: number): boolean {
    const { leg } = car;
    const toStopLine = car.distanceToStopLine;
    if (toStopLine < 0) return false;
    const junction = this.#city.signals.junctions.get(leg.nodeId);
    if (junction) {
      const { dirX, dirZ } = leg.track.at(leg.stopS - 0.5);
      const colour = signalColour(junction, phaseFor(junction, dirX, dirZ), worldTime);
      return colour === "red" || (colour === "yellow" && car.canStopWithin(toStopLine));
    }
    if (toStopLine > YIELD_WITHIN_M || this.#city.network.nodes[leg.nodeId].edges.length < 3) return false;
    const holder = this.#junctionHolders.get(leg.nodeId);
    if (holder !== undefined && holder !== car.id && !car.isCreeping) return true;
    this.#junctionHolders.set(leg.nodeId, car.id);
    return false;
  }

  #release(nodeId: number, carId: number): void {
    if (this.#junctionHolders.get(nodeId) === carId) this.#junctionHolders.delete(nodeId);
  }

  #dropFarCars(viewer: Viewer): void {
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i];
      const gap = Math.hypot(car.x - viewer.x, car.z - viewer.z);
      const isDone = car.hasLeft || (car.isWrecked && car.wreckedFor > settings.wreckSeconds && !isInView(viewer, car));
      if (!isDone && gap < settings.dropRadiusM) continue;
      this.#release(car.leg.nodeId, car.id);
      this.cars.splice(i, 1);
    }
  }

  #refill(viewer: Viewer, isStart: boolean): void {
    if (this.#level.maxCars === 0) return;
    const inReach = this.#city.roads.edgesNear(viewer, settings.activeRadiusM);
    const nearby = [...inReach].filter((edge) => this.#lanes.isOpen(edge) && isNear(edge, viewer));
    const kilometres = nearby.reduce((total, edge) => total + edge.line.length, 0) / 1000;
    const wanted = Math.min(this.#level.maxCars, Math.round(kilometres * this.#level.carsPerKm));
    for (let missing = wanted - this.cars.length; missing > 0; missing--) this.#spawn(nearby, viewer, isStart);
  }

  #spawn(edges: RoadEdge[], viewer: Viewer, isStart: boolean): void {
    for (let attempt = 0; attempt < SPAWN_TRIES; attempt++) {
      const edge = pick(edges, this.#random);
      if (this.#random() > edge.line.length / 120) continue;
      const leg = this.#lanes.buildLeg(this.#lanes.randomLane(edge, this.#random), this.#random);
      const s = this.#random() * leg.stopS;
      if (!this.#canAppearAt(leg.track.at(s), viewer, isStart)) continue;
      const kind = this.#pickKind();
      const spec = settings.kinds[kind];
      const paint = "paint" in spec ? spec.paint : pick(settings.paints, this.#random);
      this.cars.push(new TrafficDriver({ id: this.#nextId++, kind, paint, leg, s }, this.#city.ground));
      return;
    }
  }

  #canAppearAt(point: Point, viewer: Viewer, isStart: boolean): boolean {
    const gap = Math.hypot(point.x - viewer.x, point.z - viewer.z);
    const nearest = isInView(viewer, point) ? settings.spawnInViewMinM : settings.spawnMinM;
    if (gap < (isStart ? settings.startClearanceM : nearest)) return false;
    return this.cars.every((car) => Math.hypot(car.x - point.x, car.z - point.z) > settings.carSpacingM);
  }

  #pickKind(): TrafficKind {
    let roll = this.#random();
    for (const [kind, { share }] of Object.entries(settings.kinds)) {
      roll -= share;
      if (roll <= 0) return kind as TrafficKind;
    }
    return "sedan";
  }
}

function isNear(edge: RoadEdge, viewer: Point): boolean {
  const middle = edge.line.at(edge.line.length / 2);
  return Math.hypot(middle.x - viewer.x, middle.z - viewer.z) < settings.activeRadiusM;
}

function isInView(viewer: Viewer, point: Point): boolean {
  const dx = point.x - viewer.x;
  const dz = point.z - viewer.z;
  const gap = Math.hypot(dx, dz) || 1;
  return (dx * Math.sin(viewer.heading) - dz * Math.cos(viewer.heading)) / gap > VIEW_COSINE;
}
