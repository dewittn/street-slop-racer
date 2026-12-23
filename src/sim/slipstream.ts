import duels from "../../config/duels.json";
import type { Obstacle } from "./traffic";
import type { VehicleState } from "./types";

type Follower = Pick<VehicleState, "x" | "y" | "z" | "vx" | "vz">;
type Tuck = { ahead: number; side: number };

const { slipstream: tuning } = duels;
const MAX_HEIGHT_GAP_M = 3;

export class Slipstream {
  #charge = 0;
  #slingLeft = 0;
  #seconds = 0;
  #sinceShelter = Infinity;

  get pull(): number {
    if (this.#slingLeft > 0) return tuning.slingPull;
    return this.#sinceShelter < tuning.graceSeconds ? this.#charge : 0;
  }

  update(car: Follower, leaders: readonly Obstacle[], dt: number): number | undefined {
    this.#slingLeft = Math.max(0, this.#slingLeft - dt);
    const shelter = shelterBehind(car, leaders);
    if (shelter > 0) {
      this.#sinceShelter = 0;
      this.#seconds += dt;
      this.#charge = Math.min(1, this.#charge + (shelter * dt) / tuning.buildSeconds);
      return undefined;
    }
    this.#sinceShelter += dt;
    if (this.#seconds > 0 && this.#charge >= tuning.slingFrom && hasPulledOut(car, leaders)) return this.#sling();
    if (this.#sinceShelter >= tuning.graceSeconds) this.#seconds = 0;
    this.#charge = Math.max(0, this.#charge - dt / tuning.fadeSeconds);
    return undefined;
  }

  clear(): void {
    this.#charge = 0;
    this.#slingLeft = 0;
    this.#seconds = 0;
    this.#sinceShelter = Infinity;
  }

  #sling(): number {
    const drafted = this.#seconds;
    this.clear();
    this.#slingLeft = tuning.slingSeconds;
    return drafted;
  }
}

export function shelterBehind(car: Follower, leaders: readonly Obstacle[]): number {
  const reach = reachOf(car);
  const covers = tucksOf(car, leaders).filter(({ ahead, side }) => {
    return ahead >= tuning.nearestM && ahead <= reach && Math.abs(side) <= tuning.halfWidthM;
  });
  return Math.max(0, ...covers.map(({ ahead }) => 1 - (ahead / reach) * tuning.fadeWithDistance));
}

function hasPulledOut(car: Follower, leaders: readonly Obstacle[]): boolean {
  const reach = reachOf(car);
  return tucksOf(car, leaders).some(({ ahead, side }) => {
    return ahead > -tuning.nearestM && ahead < reach && Math.abs(side) > tuning.halfWidthM && Math.abs(side) < tuning.pullOutWithinM;
  });
}

function reachOf({ vx, vz }: Follower): number {
  return tuning.reachM + Math.hypot(vx, vz) * tuning.reachSeconds;
}

function tucksOf(car: Follower, leaders: readonly Obstacle[]): Tuck[] {
  const speed = Math.hypot(car.vx, car.vz);
  if (speed < tuning.minSpeed) return [];
  const [dirX, dirZ] = [car.vx / speed, car.vz / speed];
  return leaders
    .filter((other) => other.vx * dirX + other.vz * dirZ >= speed * tuning.leaderPace && Math.abs(other.y - car.y) < MAX_HEIGHT_GAP_M)
    .map((other) => {
      const [dx, dz] = [other.x - car.x, other.z - car.z];
      return { ahead: dx * dirX + dz * dirZ, side: dx * -dirZ + dz * dirX };
    });
}
