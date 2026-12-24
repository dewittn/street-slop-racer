import duels from "../../config/duels.json";
import type { Racer, VehicleState } from "./types";

export type Leaner = Pick<Racer, "id" | "vehicle" | "isWrecked" | "finishTime" | "sinceRespawn"> & { leans: boolean };
export type Lean = { target: VehicleState; gapM: number; isPushing: boolean };

const { lean: tuning } = duels;
const MAX_HEIGHT_GAP_M = 2;

export class LeanWatch {
  #current: { id: number; seconds: number } | undefined;
  #rest = tuning.firstAfterSeconds;

  update(player: Leaner, rivals: readonly Leaner[], dt: number): number | undefined {
    this.#rest = Math.max(0, this.#rest - dt);
    const current = this.#current;
    if (current) {
      current.seconds += dt;
      const leaner = rivals.find(({ id }) => id === current.id);
      if (!leaner || !canGoOn(leaner, player, current.seconds)) this.#stop();
      return undefined;
    }
    if (this.#rest > 0 || !canBeLeanedOn(player)) return undefined;
    const next = rivals.find((rival) => rival.leans && isReady(rival) && isBeside(rival, player, tuning.start));
    if (!next) return undefined;
    this.#current = { id: next.id, seconds: 0 };
    return next.id;
  }

  leanOf({ id }: Leaner, player: Leaner): Lean | undefined {
    if (this.#current?.id !== id) return undefined;
    const isWarning = this.#current.seconds < tuning.warnSeconds;
    return { target: player.vehicle, gapM: isWarning ? tuning.warnGapM : -tuning.pushM, isPushing: !isWarning };
  }

  #stop(): void {
    this.#current = undefined;
    this.#rest = tuning.restSeconds;
  }
}

function canGoOn(leaner: Leaner, player: Leaner, seconds: number): boolean {
  if (seconds > tuning.warnSeconds + tuning.leanSeconds) return false;
  return isReady(leaner) && canBeLeanedOn(player) && isBeside(leaner, player, { withinM: tuning.keepWithinM });
}

function canBeLeanedOn(player: Leaner): boolean {
  return isReady(player) && Math.hypot(player.vehicle.vx, player.vehicle.vz) > tuning.minSpeed;
}

function isReady({ isWrecked, sinceRespawn, finishTime }: Leaner): boolean {
  return !isWrecked && finishTime === undefined && sinceRespawn > tuning.freshSeconds;
}

function isBeside({ vehicle }: Leaner, player: Leaner, { nearestM = 0, withinM }: { nearestM?: number; withinM: number }): boolean {
  const { x, y, z, heading } = player.vehicle;
  const [dx, dz] = [vehicle.x - x, vehicle.z - z];
  const ahead = dx * Math.sin(heading) - dz * Math.cos(heading);
  const side = Math.abs(dx * Math.cos(heading) + dz * Math.sin(heading));
  const isLevel = Math.abs(vehicle.y - y) < MAX_HEIGHT_GAP_M && Math.abs(ahead) < tuning.lengthM;
  return isLevel && side >= nearestM && side < withinM;
}
