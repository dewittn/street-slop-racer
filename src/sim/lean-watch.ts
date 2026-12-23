import duels from "../../config/duels.json";
import type { Racer, VehicleState } from "./types";

export type Leaner = Pick<Racer, "id" | "vehicle" | "isWrecked" | "finishTime" | "sinceRespawn"> & { leans: boolean };
export type Lean = { target: VehicleState; gapM: number };

const { lean: tuning } = duels;
const MAX_HEIGHT_GAP_M = 2;

export class LeanWatch {
  #current: { id: number; seconds: number } | undefined;
  #rest = tuning.firstAfterSeconds;

  update(player: Leaner, rivals: readonly Leaner[], dt: number): number | undefined {
    this.#rest = Math.max(0, this.#rest - dt);
    if (this.#current) {
      this.#keepLeaning(player, rivals, dt);
      return undefined;
    }
    if (this.#rest > 0 || !canBeLeanedOn(player)) return undefined;
    const next = rivals.find((rival) => rival.leans && isReady(rival) && isBeside(rival, player, tuning.startWithinM));
    if (!next) return undefined;
    this.#current = { id: next.id, seconds: 0 };
    return next.id;
  }

  leanOf({ id }: Leaner, player: Leaner): Lean | undefined {
    if (this.#current?.id !== id) return undefined;
    const isWarning = this.#current.seconds < tuning.warnSeconds;
    return { target: player.vehicle, gapM: isWarning ? tuning.warnGapM : -tuning.pushM };
  }

  #keepLeaning(player: Leaner, rivals: readonly Leaner[], dt: number): void {
    const current = this.#current as { id: number; seconds: number };
    const rival = rivals.find(({ id }) => id === current.id);
    current.seconds += dt;
    const isTired = current.seconds > tuning.warnSeconds + tuning.leanSeconds;
    if (!isTired && rival && isReady(rival) && canBeLeanedOn(player) && isBeside(rival, player, tuning.keepWithinM)) return;
    this.#current = undefined;
    this.#rest = tuning.restSeconds;
  }
}

function canBeLeanedOn({ isWrecked, sinceRespawn, finishTime, vehicle }: Leaner): boolean {
  const isMoving = Math.hypot(vehicle.vx, vehicle.vz) > tuning.minSpeed;
  return !isWrecked && isMoving && finishTime === undefined && sinceRespawn > tuning.freshSeconds;
}

function isReady({ isWrecked, sinceRespawn, finishTime }: Leaner): boolean {
  return !isWrecked && finishTime === undefined && sinceRespawn > tuning.freshSeconds;
}

function isBeside({ vehicle }: Leaner, player: Leaner, withinM: number): boolean {
  const { x, y, z, heading } = player.vehicle;
  const [dx, dz] = [vehicle.x - x, vehicle.z - z];
  const ahead = dx * Math.sin(heading) - dz * Math.cos(heading);
  const side = dx * Math.cos(heading) + dz * Math.sin(heading);
  return Math.abs(vehicle.y - y) < MAX_HEIGHT_GAP_M && Math.abs(ahead) < tuning.lengthM && Math.abs(side) < withinM;
}
