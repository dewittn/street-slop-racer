import settings from "../../config/traffic.json";
import type { TrafficLevel } from "../course/types";
import { pointBox } from "../geo/polygon";
import type { Point } from "../geo/projection";
import { createRandom } from "../geo/random";
import { SpatialGrid } from "../geo/spatial-grid";
import type { City } from "../world/city";
import type { ParkedCar } from "../world/parked-cars";
import { TrafficDriver, type Lead } from "./traffic-driver";
import { TrafficFlow } from "./traffic-flow";
import { JunctionControl } from "./traffic-junctions";
import { LaneMap, type Lane } from "./traffic-lanes";
import { TrafficManners, type Call } from "./traffic-manners";
import { LaneQueues } from "./traffic-queues";
import { isInView, isWithinReach, TrafficSupply, type Viewer } from "./traffic-supply";
import { LaneChanges } from "./traffic-weaving";
import { Wreckage } from "./traffic-wreckage";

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
const SAME_QUEUE_M = 12;
const AT_THE_WRECK_M = 6;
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
  readonly #wreckage: Wreckage;
  #grid = new SpatialGrid<TrafficDriver>(GRID_CELL_M);
  #steps = 0;
  #isStill: boolean;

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
    this.#wreckage = new Wreckage(city, this.#lanes);
    this.#isStill = this.#flow.maxCars === 0;
    if (!this.#isStill) this.#supply.refresh({ viewers, racers, time: 0, isStart: true });
    this.#mapCars();
  }

  update(dt: number, worldTime: number, viewers: readonly Viewer[], racers: readonly Obstacle[], calls: readonly Call[] = []): void {
    if (this.#isStill) return;
    const step = this.#steps++;
    if (step % REFRESH_EVERY_STEPS === 0) {
      this.#dropCars(viewers);
      this.#keepWrecks(viewers, worldTime);
      if (this.#flow.maxCars > 0) this.#supply.refresh({ viewers, racers, time: worldTime, isStart: false });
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

  get overrunning(): TrafficDriver[] {
    return this.cars.filter(({ hazard, isWrecked, speed }) => !isWrecked && hazard?.isWreck && hazard.gap < 0 && speed > settings.wreck.pileUpSpeed);
  }

  knockLoose(parked: ParkedCar): void {
    const car = TrafficDriver.knockedLoose(this.#supply.takeId(), parked);
    this.cars.push(car);
    this.#grid.insert(car, pointBox(car));
    this.#isStill = false;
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
      if (car.isWrecked) continue;
      const stopIn = this.#junctions.mustStop(car, ahead, worldTime) ? car.toStopLine : undefined;
      const orders = { leads: this.#queues.leadsFor(car, ahead), stopIn, pace: this.#flow.paceAt(lane, car, worldTime), lean: lane.leanPast(car.s, this.#flow.leanAt(lane)) };
      car.decide(this.#manners.adjust(car, orders, worldTime), dt, ground);
      car.isHeldUp = car.speed < 1 && (isAtWreck(car) || (ahead?.isHeldUp === true && ahead.s - car.s < SAME_QUEUE_M));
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
    const spot = (obstacle: Obstacle, look: (car: TrafficDriver) => Lead | undefined) => {
      this.forEachNear(obstacle, NOTICE_M, (car) => {
        if (car === obstacle || car.isWrecked) return;
        const lead = look(car);
        if (lead && (!car.hazard || lead.gap < car.hazard.gap)) car.hazard = lead;
      });
    };
    for (const racer of racers) spot(racer, (car) => car.sees(racer));
    for (const other of this.cars) {
      if (other.isWrecked) spot(other, (car) => car.seesWreck(other));
      else if (other.isChangingLane) spot(other, (car) => car.sees(other));
    }
  }

  #keepWrecks(viewers: readonly Viewer[], worldTime: number): void {
    this.cars.push(...this.#wreckage.takeBack(viewers));
    this.#wreckage.survey(this.wrecks, worldTime);
    const cleared = this.#wreckage.clearOldest(viewers);
    if (cleared.size > 0) this.cars.splice(0, this.cars.length, ...this.cars.filter((car) => !cleared.has(car)));
  }

  #dropCars(viewers: readonly Viewer[]): void {
    let kept = 0;
    for (const car of this.cars) {
      if (this.#isDone(car, viewers)) {
        if (car.isInLane || !car.isWrecked) this.#queues.leave(car);
        this.#manners.forget(car);
        if (car.isWrecked) this.#wreckage.putAway(car);
      } else this.cars[kept++] = car;
    }
    this.cars.length = kept;
  }

  #isDone(car: TrafficDriver, viewers: readonly Viewer[]): boolean {
    const isAway = !isWithinReach(car, viewers, settings.reach.keepM);
    if (car.isWrecked) return isAway && car.speed === 0;
    if (car.hasLeft || isAway) return true;
    const isTiresome = car.waited > settings.forgetStuckSeconds && !car.isHeldUp;
    return isTiresome && !viewers.some((viewer) => isInView(viewer, car));
  }

  #mapCars(): void {
    this.#grid = new SpatialGrid(GRID_CELL_M);
    for (const car of this.cars) this.#grid.insert(car, pointBox(car));
  }
}

function isAtWreck({ hazard }: TrafficDriver): boolean {
  return hazard?.isWreck === true && hazard.gap < AT_THE_WRECK_M;
}
