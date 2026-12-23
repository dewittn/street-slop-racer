import rules from "../../config/scoring.json";
import type { TrafficDriver } from "./traffic-driver";
import type { Vehicle } from "./vehicle";

const FORGET_BEYOND_M = 9;

export class NearMissWatch {
  readonly #passing = new Map<number, { closest: number; wasTouched: boolean }>();

  touch(carId: number): void {
    this.#passing.set(carId, { closest: 0, wasTouched: true });
  }

  update(player: Vehicle, cars: readonly TrafficDriver[]): number {
    const { maxGapM, minSpeed } = rules.nearMiss;
    let count = 0;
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
      count++;
      player.addBoost(rules.nearMiss.boost);
    }
    return count;
  }
}
