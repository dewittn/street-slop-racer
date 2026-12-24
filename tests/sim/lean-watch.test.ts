import { describe, expect, test } from "bun:test";
import duels from "../../config/duels.json";
import { LeanWatch, type Leaner } from "../../src/sim/lean-watch";
import type { VehicleState } from "../../src/sim/types";

const { firstAfterSeconds, warnSeconds, leanSeconds, restSeconds, warnGapM, pushM, minSpeed, freshSeconds } = duels.lean;
const STEP = 0.05;
const car = (id: number, x: number, changes: Partial<Leaner> = {}, speed = 40): Leaner => ({
  id,
  leans: id > 0,
  isWrecked: false,
  sinceRespawn: Infinity,
  vehicle: { x, y: 0, z: 0, heading: 0, vx: 0, vz: -speed } as VehicleState,
  ...changes,
});

function run(watch: LeanWatch, seconds: number, player: Leaner, rivals: Leaner[]): number[] {
  const honks: number[] = [];
  for (let t = 0; t < seconds; t += STEP) {
    const id = watch.update(player, rivals, STEP);
    if (id !== undefined) honks.push(id);
  }
  return honks;
}

describe("a pushy rival", () => {
  const player = car(0, 0);

  test("honks and closes in before it leans, then rests", () => {
    const watch = new LeanWatch();
    const rival = car(2, 3);
    expect(run(watch, firstAfterSeconds + STEP * 2, player, [rival])).toEqual([2]);
    expect(watch.leanOf(rival, player)).toMatchObject({ target: player.vehicle, gapM: warnGapM, isPushing: false });
    run(watch, warnSeconds, player, [rival]);
    expect(watch.leanOf(rival, player)).toMatchObject({ gapM: -pushM, isPushing: true });
    run(watch, leanSeconds + STEP, player, [rival]);
    expect(watch.leanOf(rival, player)).toBeUndefined();
    expect(run(watch, restSeconds * 0.8, player, [rival])).toEqual([]);
  });

  test("never leans together with another one", () => {
    const watch = new LeanWatch();
    const rivals = [car(1, -3), car(2, 3)];
    run(watch, firstAfterSeconds + warnSeconds, player, rivals);
    expect(rivals.filter((rival) => watch.leanOf(rival, player))).toHaveLength(1);
  });

  test("gives up when the player gets away", () => {
    const watch = new LeanWatch();
    run(watch, firstAfterSeconds + STEP * 2, player, [car(2, 3)]);
    run(watch, STEP, player, [car(2, 12)]);
    expect(watch.leanOf(car(2, 12), player)).toBeUndefined();
  });
});

describe("nobody leans", () => {
  const honksWith = (player: Leaner, rival: Leaner) => run(new LeanWatch(), firstAfterSeconds * 2, player, [rival]);

  test("when the cars are already touching, so the honk always comes first", () => {
    expect(honksWith(car(0, 0), car(1, duels.lean.start.nearestM - 0.2))).toEqual([]);
  });

  test("when the rival is clean, too far away or wrecked", () => {
    expect(honksWith(car(0, 0), car(1, 3, { leans: false }))).toEqual([]);
    expect(honksWith(car(0, 0), car(1, 9))).toEqual([]);
    expect(honksWith(car(0, 0), car(1, 3, { isWrecked: true }))).toEqual([]);
  });

  test("on a player who is slow, wrecked, finished or just back on the course", () => {
    expect(honksWith(car(0, 0, {}, minSpeed / 2), car(1, 3))).toEqual([]);
    expect(honksWith(car(0, 0, { isWrecked: true }), car(1, 3))).toEqual([]);
    expect(honksWith(car(0, 0, { finishTime: 40 }), car(1, 3))).toEqual([]);
    expect(honksWith(car(0, 0, { sinceRespawn: freshSeconds / 2 }), car(1, 3))).toEqual([]);
  });
});
