import settings from "../../config/traffic.json";
import type { TrafficLevel } from "../course/types";
import type { Point } from "../geo/projection";
import { createRandom } from "../geo/random";
import { SpatialGrid } from "../geo/spatial-grid";
import type { City } from "../world/city";
import type { TrafficDriver } from "./traffic-driver";
import { TrafficFlow } from "./traffic-flow";
import { JunctionControl } from "./traffic-junctions";
import { LaneMap, type Lane } from "./traffic-lanes";
import { TrafficManners, type Call } from "./traffic-manners";
import { LaneQueues } from "./traffic-queues";
import { isWithinReach, TrafficSupply, type Viewer } from "./traffic-supply";
import { LaneChanges } from "./traffic-weaving";

export type Obstacle = Point & { y: number; heading: number; vx: number; vz: number };

const DECIDE_EVERY_STEPS = 4;
const DECIDE_FAR_EVERY_STEPS = 8;
const FAR_M = 160;
const REFRESH_EVERY_STEPS = 16;
const GRID_EVERY_STEPS = 6;
const SPOT_EVERY_STEPS = 8;
const HEAR_EVERY_STEPS = 8;
const GRID_CELL_M = 14;
const GRID_SLACK_M = 6;
const NOTICE_M = 70;
const BLIND_SPOT_COSINE = 0.4;
const SEED = 7307;

export class Traffic {
  readonly cars: TrafficDriver[] = [];
  readonly #city: City;
  readonly #flow: TrafficFlow;
  readonly #lanes: LaneMap;
  readonly #junctions: JunctionControl;
  readonly #queues: LaneQueues;
  readonly #supply: TrafficSupply;
  readonly #changes: LaneChanges;
  readonly #manners: TrafficManners;
  #grid = new SpatialGrid<TrafficDriver>(GRID_CELL_M);
  #steps = 0;

  constructor(city: City, level: TrafficLevel, closedEdges: ReadonlySet<number>, viewers: readonly Viewer[], racers: readonly Point[] = []) {
    const random = createRandom(SEED);
    this.#city = city;
    this.#flow = new TrafficFlow(level, city);
    this.#lanes = new LaneMap(city, closedEdges, this.#flow.carsPerLaneKm);
    this.#junctions = new JunctionControl(this.#lanes, this.#flow, random);
    this.#queues = new LaneQueues(this.#lanes, this.#junctions, random, (point, radius, visit) => this.forEachNear(point, radius, visit));
    this.#supply = new TrafficSupply(this.cars, { city, lanes: this.#lanes, flow: this.#flow, queues: this.#queues, random });
    this.#changes = new LaneChanges(this.#lanes, this.#queues, random);
    this.#manners = new TrafficManners(city, this.#lanes);
    if (this.#flow.maxCars > 0) this.#supply.refresh({ viewers, racers, time: 0, isStart: true });
    this.#mapCars();
  }

  update(dt: number, worldTime: number, viewers: readonly Viewer[], racers: readonly Obstacle[], calls: readonly Call[] = []): void {
    if (this.#flow.maxCars === 0) return;
    const step = this.#steps++;
    if (step % REFRESH_EVERY_STEPS === 0) {
      this.#dropCars(viewers);
      this.#supply.refresh({ viewers, racers, time: worldTime, isStart: false });
      for (const lane of this.#queues.busy) lane.isFar = viewers.every((viewer) => lane.isBeyond(viewer, FAR_M));
    }
    if (step % GRID_EVERY_STEPS === 0) this.#mapCars();
    if (step % SPOT_EVERY_STEPS === 0) this.#spotHazards(racers);
    if (step % HEAR_EVERY_STEPS === 0) for (const call of calls) this.#manners.hear(this.cars, call, worldTime);
    for (const lane of this.#queues.busy) {
      const every = lane.isFar ? DECIDE_FAR_EVERY_STEPS : DECIDE_EVERY_STEPS;
      if ((lane.id + step) % every === 0) this.#direct(lane, dt * every, worldTime);
    }
    for (const car of this.cars) this.#move(car, dt);
    if (step % DECIDE_EVERY_STEPS === 1) this.#changes.consider(this.cars, dt * DECIDE_EVERY_STEPS, racers);
  }

  get frightened(): ReadonlySet<TrafficDriver> {
    return this.#manners.frightened;
  }

  takeAnswers(): TrafficDriver[] {
    return this.#manners.answers.splice(0);
  }

  get wrecks(): TrafficDriver[] {
    return this.cars.filter((car) => car.isWrecked);
  }

  near(point: Point, radius: number): TrafficDriver[] {
    const found: TrafficDriver[] = [];
    this.forEachNear(point, radius, (car) => found.push(car));
    return found;
  }

  forEachNear({ x, z }: Point, radius: number, visit: (car: TrafficDriver) => void): void {
    this.#grid.forEachNear(x, z, radius + GRID_SLACK_M, visit);
  }

  #direct(lane: Lane, dt: number, worldTime: number): void {
    const { ground } = this.#city;
    let ahead: TrafficDriver | undefined;
    for (const car of lane.cars) {
      const stopIn = this.#junctions.mustStop(car, ahead, worldTime) ? car.toStopLine : undefined;
      const orders = { leads: this.#queues.leadsFor(car, ahead), stopIn, pace: this.#flow.paceAt(lane, car, worldTime), lean: this.#flow.leanAt(lane) };
      car.decide(this.#manners.adjust(car, orders, worldTime), dt, ground);
      ahead = car;
    }
  }

  #move(car: TrafficDriver, dt: number): void {
    if (car.isWrecked) {
      if (car.isInLane) this.#queues.leave(car);
      this.#manners.forget(car);
      car.slide(dt, this.#city);
      return;
    }
    if (car.hasLeft) return;
    car.coast(dt, this.#city.ground);
    this.#queues.advance(car);
  }

  #spotHazards(racers: readonly Obstacle[]): void {
    for (const car of this.cars) car.hazard = undefined;
    const spot = (obstacle: Obstacle) => {
      this.forEachNear(obstacle, NOTICE_M, (car) => {
        if (car === obstacle) return;
        const lead = car.sees(obstacle);
        if (lead && (!car.hazard || lead.gap < car.hazard.gap)) car.hazard = lead;
      });
    };
    for (const racer of racers) spot(racer);
    for (const car of this.cars) if (car.isWrecked || car.isChangingLane) spot(car);
  }

  #dropCars(viewers: readonly Viewer[]): void {
    let kept = 0;
    for (const car of this.cars) {
      if (this.#isDone(car, viewers)) {
        this.#queues.leave(car);
        this.#manners.forget(car);
      } else this.cars[kept++] = car;
    }
    this.cars.length = kept;
  }

  #isDone(car: TrafficDriver, viewers: readonly Viewer[]): boolean {
    if (car.hasLeft || !isWithinReach(car, viewers, settings.reach.keepM)) return true;
    const isTiresome = car.wreckedFor > settings.wreckSeconds || car.waited > settings.forgetStuckSeconds;
    return isTiresome && !viewers.some((viewer) => isInView(viewer, car));
  }

  #mapCars(): void {
    this.#grid = new SpatialGrid(GRID_CELL_M);
    for (const car of this.cars) this.#grid.insert(car, { minX: car.x, maxX: car.x, minZ: car.z, maxZ: car.z });
  }
}

function isInView(viewer: Viewer, point: Point): boolean {
  const dx = point.x - viewer.x;
  const dz = point.z - viewer.z;
  const gap = Math.hypot(dx, dz) || 1;
  return (dx * Math.sin(viewer.heading) - dz * Math.cos(viewer.heading)) / gap > BLIND_SPOT_COSINE;
}
