import { expect, test } from "bun:test";
import rules from "../../config/scoring.json";
import { NearMissWatch } from "../../src/sim/near-miss";
import type { TrafficDriver } from "../../src/sim/traffic-driver";
import type { Vehicle } from "../../src/sim/vehicle";

const { restSeconds, boost } = rules.nearMiss;
const FRAME = 1 / 60;
const SPEED = 30;

function drivePast(carsAt: readonly number[], seconds: number): { count: number; boosts: number } {
  let boosts = 0;
  const state = { x: 0, z: 0 };
  const player = { state, speed: SPEED, addBoost: (amount: number) => (boosts += amount) } as unknown as Vehicle;
  const cars = carsAt.map((z, id) => ({ id, x: 2.6, z, isWrecked: false }) as TrafficDriver);
  const watch = new NearMissWatch();
  let count = 0;
  for (let time = 0; time < seconds; time += FRAME) {
    state.z = -time * SPEED;
    count += watch.update(player, cars, FRAME);
  }
  return { count, boosts };
}

test("a close pass at speed is a near miss, and fills some boost", () => {
  expect(drivePast([-40], 3)).toEqual({ count: 1, boosts: boost });
});

test("a long queue isn't one near miss after another", () => {
  const seconds = 6;
  const queue = Array.from({ length: 20 }, (_, i) => -20 - i * 7);
  const { count } = drivePast(queue, seconds);
  expect(count).toBeGreaterThan(2);
  expect(count).toBeLessThanOrEqual(Math.ceil(seconds / restSeconds));
});
