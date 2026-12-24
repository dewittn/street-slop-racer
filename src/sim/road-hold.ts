import physics from "../../config/physics.json";
import type { RoadEdge } from "../world/road-network";
import type { RoadLocator } from "./road-locator";
import { placeFacing } from "./street-guide";
import type { VehicleState } from "./types";

const { aheadM, aheadSeconds } = physics.straighten;

export class RoadHold {
  readonly #locator: RoadLocator;
  #edge?: RoadEdge;

  constructor(locator: RoadLocator) {
    this.#locator = locator;
  }

  headingFor(car: Pick<VehicleState, "x" | "y" | "z" | "heading" | "vx" | "vz">): number | undefined {
    const spots = this.#locator.spotsUnder(car, () => true, this.#edge).filter(({ gap }) => gap === 0);
    const place = placeFacing(spots, car.heading);
    this.#edge = place?.edge;
    if (!place) return undefined;
    const way = place.isForward ? 1 : -1;
    const ahead = aheadM + Math.hypot(car.vx, car.vz) * aheadSeconds;
    const { dirX, dirZ } = place.edge.line.at(place.s + ahead * way);
    return Math.atan2(dirX * way, -dirZ * way);
  }
}
