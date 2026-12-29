import type { City } from "../world/city";
import { clearHalfWidth } from "../world/kerbs";
import { reachAt } from "../world/road-network";
import type { RoadHold } from "./road-hold";
import type { VehicleState } from "./types";

const EVERY_STEPS = 6;
const SEARCH_M = 16;
const KERB_M = 3;
const USUAL_HALF_WIDTH_M = 5;

export class RoadFeel {
  isOnRoad = true;
  halfWidth = USUAL_HALF_WIDTH_M;
  heading?: number;
  readonly #hold?: RoadHold;
  #steps: number;

  constructor(hold?: RoadHold, firstStep = 0) {
    this.#hold = hold;
    this.#steps = firstStep;
  }

  feel(vehicle: VehicleState, { roads, drives, drivingSide }: Pick<City, "roads" | "drives" | "drivingSide">): void {
    if (this.#steps++ % EVERY_STEPS !== 0) return;
    const hits = roads.hitsNear(vehicle, SEARCH_M);
    this.isOnRoad = hits.some(({ edge, s, side, distance }) => distance <= reachAt(edge, s, side) + KERB_M) || drives.isBeside(vehicle, KERB_M);
    if (hits.length > 0) this.halfWidth = clearHalfWidth(hits[0].edge, drivingSide);
    this.heading = this.#hold?.headingFor(vehicle);
  }
}
