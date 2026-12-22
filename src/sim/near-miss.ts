import rules from "../../config/scoring.json";
import type { TrafficDriver } from "./traffic-driver";
import type { Vehicle } from "./vehicle";

const FORGET_BEYOND_M = 9;

export class NearMissWatch {
  readonly #passing = new Map<number, { closest: number; wasTouched: boolean }>();
  #combo = 0;
  #sinceLast = Infinity;

  touch(carId: number): void {
    this.#passing.set(carId, { closest: 0, wasTouched: true });
    this.#combo = 0;
  }

  update(player: Vehicle, cars: readonly TrafficDriver[], dt: number): number {
    const { maxGapM, minSpeed, comboSeconds } = rules.nearMiss;
    this.#sinceLast += dt;
    if (this.#sinceLast > comboSeconds) this.#combo = 0;
    let isNew = false;
    for (const car of cars) {
      const gap = Math.hypot(car.x - player.state.x, car.z - player.state.z);
      const pass = this.#passing.get(car.id);
      if (gap < FORGET_BEYOND_M) {
        if (!pass) this.#passing.set(car.id, { closest: gap, wasTouched: car.isWrecked });
        else pass.closest = Math.min(pass.closest, gap);
        continue;
      }
      if (!pass) continue;
      this.#passing.delete(car.id);
      if (pass.wasTouched || pass.closest > maxGapM || player.speed < minSpeed) continue;
      isNew = true;
      this.#combo++;
      this.#sinceLast = 0;
      player.addBoost(rules.nearMiss.boost);
    }
    return isNew ? this.#combo : 0;
  }
}
