import race from "../../config/race.json";
import type { Gate } from "../course/types";
import type { CourseAlert, VehicleState } from "./types";

export type Sighting = { car: VehicleState; gate: Gate; isNearRoute: boolean; metresPastGate: number };

const { missedAfterM, missedWithinM, delaySeconds } = race.courseAlert;

export class CourseWatch {
  #alert?: CourseAlert;
  #suspicion?: CourseAlert;
  #seconds = 0;

  get alert(): CourseAlert | undefined {
    return this.#alert;
  }

  update(sighting: Sighting, dt: number): void {
    const suspicion = this.#judge(sighting);
    this.#seconds = suspicion === this.#suspicion ? this.#seconds + dt : 0;
    this.#suspicion = suspicion;
    if (!suspicion) this.#alert = undefined;
    else if (this.#seconds >= delaySeconds[suspicion]) this.#alert = suspicion;
  }

  clear(): void {
    this.#alert = undefined;
    this.#suspicion = undefined;
    this.#seconds = 0;
  }

  #judge({ car, gate, isNearRoute, metresPastGate }: Sighting): CourseAlert | undefined {
    if (isNearRoute && metresPastGate <= missedAfterM) return undefined;
    if (this.#alert === "missed-gate" || isLeavingBehind(gate, car)) return "missed-gate";
    return isNearRoute ? undefined : "off-course";
  }
}

function isLeavingBehind(gate: Gate, car: VehicleState): boolean {
  const dx = car.x - gate.x;
  const dz = car.z - gate.z;
  const isBeyond = dx * gate.dirX + dz * gate.dirZ > missedAfterM;
  const isMovingAway = dx * car.vx + dz * car.vz > 0;
  return isBeyond && isMovingAway && Math.hypot(dx, dz) < missedWithinM;
}
