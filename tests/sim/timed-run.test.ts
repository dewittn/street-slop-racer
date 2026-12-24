import { describe, expect, test } from "bun:test";
import derby from "../../config/derby.json";
import type { RaceRequest } from "../../src/course/types";
import { pointsOf, timedRunFor, viewOf } from "../../src/sim/timed-run";
import type { RaceView } from "../../src/sim/types";

const PLAN = { seed: 1, legs: [{ metres: 300, turns: 1, seconds: 20 }, { metres: 400, turns: 1, seconds: 15 }] };
const setup = { traffic: "light", speed: "fast", rivals: 0, carId: "comet" } as const;
const request = (route: object, rush?: typeof PLAN) => ({ route, rush, setup }) as unknown as RaceRequest;
const standing = (time: number) => ({ time, player: { vehicle: { vx: 0, vz: 0 } } }) as Pick<RaceView, "time" | "player">;

describe("a game against the clock", () => {
  test("is a rush, a derby, or nothing at all", () => {
    expect(timedRunFor(request({ isRush: true }, PLAN))!.game).toBe("rush");
    expect(timedRunFor(request({ isFree: true, isDerby: true }))!.game).toBe("derby");
    expect(timedRunFor(request({ isFree: true }))).toBeUndefined();
  });

  test("everything a screen shows survives the trip to another computer", () => {
    const run = timedRunFor(request({ isDerby: true }))!;
    run.follow(standing(derby.clock.seconds - 5), [{ type: "ram", count: 1 }]);
    const view = JSON.parse(JSON.stringify(viewOf(run)));
    expect(view).toEqual({ game: "derby", clock: { secondsLeft: 5, isLow: true }, score: { cars: 1, metres: 0, seconds: derby.clock.seconds - 5 } });
    const rush = JSON.parse(JSON.stringify(viewOf(timedRunFor(request({}, PLAN))!)));
    expect(rush).toMatchObject({ game: "rush", multiplier: 1, score: { points: 0, corners: 0 }, clock: { isLow: false } });
  });

  test("a view keeps its numbers when the run goes on", () => {
    const run = timedRunFor(request({ isDerby: true }))!;
    const before = viewOf(run);
    run.follow(standing(1), [{ type: "ram", count: 1 }]);
    expect(pointsOf(before)).toBe(0);
    expect(pointsOf(viewOf(run))).toBe(1);
  });
});
