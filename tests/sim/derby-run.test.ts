import { beforeAll, describe, expect, test } from "bun:test";
import tuning from "../../config/derby.json";
import { requestDerby } from "../../src/course/derby";
import { DerbyRun } from "../../src/sim/derby-run";
import { Race } from "../../src/sim/race";
import type { RaceEvent, RaceView } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import type { City } from "../../src/world/city";
import { FRAME, loneSedan } from "../hill-race";
import { loadRussianHill } from "../russian-hill";

const { seconds, lowSeconds } = tuning.clock;
let city: City;

beforeAll(async () => {
  city = await loadRussianHill();
});

function at(time: number, speed = 0): Pick<RaceView, "time" | "player"> {
  return { time, player: { vehicle: { vx: speed, vz: 0 } } } as Pick<RaceView, "time" | "player">;
}

function startDerby(): Race {
  const { area, network } = city;
  const request = requestDerby({ area, network, setup: { traffic: "heavy", speed: "fast", rivals: 0, carId: "comet" }, closedEdges: new Set() })!;
  return new Race({ city, route: request.route, setup: request.setup, closedEdges: new Set(), playerName: "You" });
}

function ram(race: Race): RaceEvent[] {
  const target = loneSedan(race);
  const [dirX, dirZ] = [Math.sin(target.heading), -Math.cos(target.heading)];
  const speed = target.speed + 15;
  Object.assign(race.player.vehicle, { x: target.x - dirX * 7, z: target.z - dirZ * 7, y: target.y, heading: target.heading, vx: dirX * speed, vz: dirZ * speed });
  return Array.from({ length: 40 }, () => race.update(FRAME, { ...NO_INPUT, throttle: 1 })).flat();
}

describe("the run", () => {
  test("counts cars, distance and time until the clock runs out", () => {
    const run = new DerbyRun();
    expect(run.follow(at(2, 20), [{ type: "ram", count: 1 }])).toEqual([{ type: "ram", count: 1 }]);
    run.follow(at(3, 20), [{ type: "ram", count: 2 }, { type: "ram", count: 3 }]);
    expect(run.score).toEqual({ cars: 3, metres: 60, seconds: 3 });
    expect(run.follow(at(seconds - lowSeconds + 0.5), [])).toContainEqual({ type: "clock-low", secondsLeft: lowSeconds });
    expect(run.follow(at(seconds), [])).toEqual([{ type: "time-up", isCleared: false }]);
    expect(run.isOver).toBe(true);
    run.follow(at(seconds + 5), [{ type: "ram", count: 4 }]);
    expect(run.score.cars).toBe(3);
  });

  test("taking another person down counts as a car, being taken down doesn't", () => {
    const run = new DerbyRun();
    const takedown = { type: "takedown", byId: 0, by: "Ana", victimId: 1, victim: "Ben", isByPlayer: true, isOfPlayer: false } as const;
    run.follow(at(1), [{ type: "ram", count: 1 }, takedown, { ...takedown, isByPlayer: false, isOfPlayer: true }]);
    expect(run.score.cars).toBe(2);
  });
});

describe("the race under it", () => {
  test("counts down first, unlike a free drive", () => {
    expect(startDerby().phase).toBe("countdown");
  });

  test("the first hit on a car counts, gives boost and starts a chain", () => {
    const race = startDerby();
    while (race.phase === "countdown") race.update(FRAME, NO_INPUT);
    race.player.vehicle.boostCharge = 0;
    const rams = ram(race).filter((event) => event.type === "ram");
    expect(rams.map(({ count }) => count)).toEqual(rams.map((_, i) => i + 1));
    expect(rams.length).toBeGreaterThan(0);
    expect(race.player.vehicle.boostCharge).toBeGreaterThanOrEqual(Math.min(1, tuning.ram.boost * rams.length) - 0.01);
    expect(race.style.moves).toBeGreaterThanOrEqual(rams.length);
  });
});
