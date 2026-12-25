import type { PerspectiveCamera } from "three";
import look from "../../../../config/race-look.json";
import type { City } from "../../../world/city";
import type { ParkedCar } from "../../../world/parked-cars";
import { bodySpecFor } from "../car-shape/body-spec";
import { CarRig, createCarSample } from "./car-rig";
import type { Sight } from "./sight";

export type ParkedInSight = { upClose: readonly ParkedCar[]; far: readonly ParkedCar[] };

const { most, mostUpClose, upCloseWithinM, withinM, mostRigs } = look.cars.parked;

export class ParkedRow {
  readonly #parked: City["parked"];
  readonly #rigs = new Map<number, CarRig>();
  readonly #sample = createCarSample();

  constructor(parked: City["parked"]) {
    this.#parked = parked;
  }

  seenFrom({ position }: PerspectiveCamera, sight: Sight, gone: ReadonlySet<number>): ParkedInSight {
    const upClose: ParkedCar[] = [];
    const far: ParkedCar[] = [];
    this.#parked.forEachNear(position.x, position.z, withinM, (car) => {
      if (gone.has(car.id) || !sight.covers(car)) return;
      (sight.rangeTo(car) < upCloseWithinM ? upClose : far).push(car);
    });
    upClose.sort((a, b) => sight.rangeTo(a) - sight.rangeTo(b));
    far.push(...upClose.splice(mostUpClose));
    return { upClose, far: far.slice(0, most) };
  }

  rigFor(car: ParkedCar): CarRig {
    const known = this.#rigs.get(car.id);
    if (known) return known;
    if (this.#rigs.size >= mostRigs) this.#rigs.clear();
    const rig = new CarRig(bodySpecFor(car.kind), car.paint, car.id);
    const { x, y, z, heading, pitch, roll } = car;
    rig.update(Object.assign(this.#sample, { x, y, z, heading, pitch, roll }), 0);
    this.#rigs.set(car.id, rig);
    return rig;
  }
}
