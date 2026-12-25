import physics from "../../config/physics.json";
import type { SpatialGrid } from "../geo/spatial-grid";
import type { CarSpec } from "../sim/cars";
import { collideBodies, collideWithWalls, travelParts, type Heft } from "../sim/collision";
import { ramParked, touchParked } from "../sim/parked-contact";
import { RoadFeel } from "../sim/road-feel";
import { RoadHold } from "../sim/road-hold";
import { RoadLocator } from "../sim/road-locator";
import type { DriveInput, VehicleState } from "../sim/types";
import { Vehicle, type VehicleMemory } from "../sim/vehicle";
import type { City, Wall } from "../world/city";
import type { OtherCar } from "./other-car";
import { Slack, type Pose } from "./slack";

type Surroundings = { city: City; closures: SpatialGrid<Wall>; brokenProps: ReadonlySet<number>; bouncesOffCars: boolean };

const NEAR_M = 30;
const PARKED_NEAR_M = 6;
const { ram } = physics.collision;

export class OwnCar {
  readonly #car: Vehicle;
  readonly #around: Surroundings;
  readonly #feel: RoadFeel;
  readonly #slack = new Slack();
  readonly #heft: Heft;
  readonly #rammed = new Set<number>();

  constructor(spec: CarSpec, start: VehicleState, around: Surroundings) {
    this.#car = new Vehicle(spec, start, around.city.ground);
    this.#around = around;
    this.#feel = new RoadFeel(new RoadHold(new RoadLocator(around.city)));
    const { weight, steadiness } = ram.traffic;
    this.#heft = around.bouncesOffCars ? { mass: spec.massKg * weight, steadiness } : { mass: Infinity, steadiness: 1 };
  }

  get state(): VehicleState {
    return this.#car.state;
  }

  recall(state: VehicleState, memory: VehicleMemory): void {
    this.#car.recall(state, memory);
    this.#rammed.clear();
  }

  drive(input: DriveInput, others: Iterable<OtherCar>, step: number): void {
    const { city, closures } = this.#around;
    const car = this.#car;
    const parts = travelParts(car.speed, physics.stepSeconds);
    for (let i = 0; i < parts; i++) {
      this.#feel.feel(car.state, city);
      car.step(input, { ground: city.ground, isOnRoad: this.#feel.isOnRoad, roadHeading: this.#feel.heading }, physics.stepSeconds / parts);
      collideWithWalls(car.state, city.walls);
      collideWithWalls(car.state, closures);
    }
    this.#meetParked();
    for (const other of others) {
      if (Math.abs(other.x - car.state.x) > NEAR_M || Math.abs(other.z - car.state.z) > NEAR_M) continue;
      other.advanceTo(step);
      collideBodies(car.state, this.#heft, other, { mass: other.mass, steadiness: 0 });
    }
  }

  #meetParked(): void {
    const { city, brokenProps } = this.#around;
    const { state } = this.#car;
    city.parked.forEachNear(state.x, state.z, PARKED_NEAR_M, (parked) => {
      if (brokenProps.has(parked.id) || this.#rammed.has(parked.id)) return;
      if (!touchParked(state, this.#heft, parked)?.knocksLoose) return;
      this.#rammed.add(parked.id);
      ramParked(state, this.#heft, parked);
    });
  }

  keepShowing(shown: Pose): void {
    this.#slack.take(shown, this.state);
  }

  show(out: Pose, dt: number): void {
    this.#slack.ease(dt);
    this.#slack.show(this.state, out);
  }
}
