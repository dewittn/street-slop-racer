import { beforeAll, describe, expect, test } from "bun:test";
import settings from "../../config/horns.json";
import physics from "../../config/physics.json";
import { HORNS, readHorn } from "../../src/course/horns";
import type { RaceSetup } from "../../src/course/types";
import { Horn, signalFor, type Signal } from "../../src/sim/horn";
import { Traffic } from "../../src/sim/traffic";
import type { TrafficDriver } from "../../src/sim/traffic-driver";
import type { RaceEvent } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import type { City } from "../../src/world/city";
import { flatCity, way } from "../flat-world";
import { FRAME, hillCourse } from "../hill-race";
import { loadRussianHill } from "../russian-hill";

const STEP = physics.stepSeconds;
const NO_CLOSURES: ReadonlySet<number> = new Set();
const SPEED = 25;
const { makeWay } = settings;
let hill: City;
let highway: City;

beforeAll(async () => {
  hill = await loadRussianHill();
  const freeway = { highway: "motorway", oneway: "yes", lanes: "3", name: "Bay Freeway" };
  const [a, b, c, d] = [{ x: 0, z: 470, node: 1 }, { x: 0, z: -470, node: 2 }, { x: -60, z: -470, node: 3 }, { x: -60, z: 470, node: 4 }];
  const bends = [way(3, freeway, [b, { x: -30, z: -490, node: 30 }, c]), way(4, freeway, [d, { x: -30, z: 490, node: 40 }, a])];
  highway = flatCity([way(1, freeway, [a, b]), way(2, freeway, [c, d]), ...bends], []);
});

function northbound(z: number, signal: Signal | undefined, x = 0, blast = 1) {
  const car = { x, y: 0, z, heading: 0, vx: 0, vz: -SPEED, yawRate: 0 };
  return { car, call: signal && { from: car, rules: new Horn(signal).rules, blast } };
}

function sidesTaken(xAt: (seconds: number) => number, blastAt: (seconds: number) => number = () => 1): Map<number, Set<number>> {
  const sides = new Map<number, Set<number>>();
  const traffic = new Traffic(highway, "heavy", NO_CLOSURES, [northbound(200, "siren").car]);
  for (let step = 0; step * STEP * SPEED < 350; step++) {
    const seconds = step * STEP;
    const { car, call } = northbound(200 - seconds * SPEED, "siren", xAt(seconds), blastAt(seconds));
    traffic.update(STEP, seconds, [car], [], call && [call]);
    for (const { id, reaction } of traffic.cars) {
      const side = reaction?.mood === "way" ? Math.sign(Math.round(reaction.lean * 10)) : 0;
      if (side !== 0) sides.set(id, (sides.get(id) ?? new Set()).add(side));
    }
  }
  return sides;
}

function driveNorth(city: City, signal: Signal | undefined, each: (cars: readonly TrafficDriver[], z: number) => void): Traffic {
  const traffic = new Traffic(city, "heavy", NO_CLOSURES, [northbound(200, signal).car]);
  for (let step = 0; step * STEP * SPEED < 350; step++) {
    const z = 200 - step * STEP * SPEED;
    const { car, call } = northbound(z, signal);
    traffic.update(STEP, step * STEP, [car], [], call && [call]);
    if (step * STEP > 3) each(traffic.cars, z);
  }
  return traffic;
}

function carsInTheWay(city: City, signal: Signal | undefined): number {
  let count = 0;
  driveNorth(city, signal, (cars, z) => {
    count += cars.filter((car) => Math.abs(car.x) < 1.4 && z - car.z > 5 && z - car.z < 45).length;
  });
  return count;
}

describe("the horn button", () => {
  test("a horn sounds while it's held, and each press is a new blast", () => {
    const horn = new Horn("classic");
    horn.press(true);
    horn.press(true);
    expect([horn.isSounding, horn.blasts]).toEqual([true, 1]);
    horn.press(false);
    expect(horn.isSounding).toBe(false);
    horn.press(true);
    expect(horn.blasts).toBe(2);
  });

  test("a siren starts on, and each press switches it", () => {
    const siren = new Horn("siren");
    expect(siren.isSounding).toBe(true);
    siren.press(true);
    siren.press(true);
    expect(siren.isSounding).toBe(false);
    siren.press(false);
    expect(siren.isSounding).toBe(false);
    siren.press(true);
    expect([siren.isSounding, siren.blasts]).toEqual([true, 2]);
  });

  test("the police car always has a siren, other cars the horn you picked", () => {
    for (const horn of HORNS) {
      expect(signalFor({ carId: "comet", horn })).toBe(horn);
      expect(signalFor({ carId: "patrol", horn })).toBe("siren");
    }
    expect(signalFor({ carId: "comet" })).toBe("classic");
    expect(readHorn("kazoo")).toBe("classic");
  });
});

describe("drivers who hear it", () => {
  test("a siren opens a way through heavy traffic", () => {
    expect(carsInTheWay(highway, undefined)).toBeGreaterThan(300);
    expect(carsInTheWay(highway, "siren")).toBeLessThan(carsInTheWay(highway, undefined) * 0.35);
  });

  test("everyone picks a side once, however much the police car weaves", () => {
    for (const period of [2, 7]) {
      const sides = [...sidesTaken((seconds) => 4 * Math.sin((2 * Math.PI * seconds) / period)).values()];
      expect(sides.length).toBeGreaterThan(30);
      expect(sides.filter(({ size }) => size > 1)).toEqual([]);
    }
  });

  test("switching the siren off and on lets them pick again", () => {
    const sides = sidesTaken((seconds) => (seconds < 5 ? -4 : 4), (seconds) => (seconds < 5 ? 1 : 2));
    expect([...sides.values()].some(({ size }) => size > 1)).toBe(true);
  });

  test("everyone stays on the road and out of their neighbour's lane while they make way", () => {
    let closest = Infinity;
    let widest = -Infinity;
    driveNorth(highway, "siren", (cars) => {
      const moved = cars.filter((car) => car.isInLane && car.reaction?.mood === "way");
      for (const { leg, drift } of moved) widest = Math.max(widest, Math.abs(leg.lane.side + drift) - leg.lane.edge.halfWidth);
      for (const car of moved) {
        for (const other of cars) {
          const isBeside = other !== car && other.isInLane && other.leg.lane.edge === car.leg.lane.edge && Math.abs(other.s - car.s) < 4;
          if (isBeside && other.leg.lane !== car.leg.lane) closest = Math.min(closest, Math.abs(other.leg.lane.side + other.drift - car.leg.lane.side - car.drift));
        }
      }
    });
    expect(widest).toBeLessThanOrEqual(-makeWay.edgeM + 0.01);
    expect(closest).toBeGreaterThan(1.7);
  });

  test("they go back to their own lane afterwards", () => {
    const traffic = driveNorth(highway, "classic", () => undefined);
    expect(traffic.cars.some(({ reaction }) => reaction)).toBe(true);
    const { car } = northbound(-150, undefined);
    for (let step = 0; step * STEP < 9; step++) traffic.update(STEP, 14 + step * STEP, [car], []);
    expect(traffic.cars.filter(({ reaction }) => reaction)).toEqual([]);
  });

  test("cross traffic waits for a siren, but not for a horn", () => {
    const middle = { x: 0, z: 0, node: 1 };
    const across = [{ x: -300, z: 0, node: 2 }, middle, { x: 300, z: 0, node: 3 }];
    const along = [{ x: 0, z: 300, node: 4 }, middle, { x: 0, z: -300, node: 5 }];
    const city = flatCity([way(1, { highway: "secondary" }, across), way(2, { highway: "primary" }, along)], []);
    const moods = (signal: Signal) => {
      const seen = new Set<string>();
      driveNorth(city, signal, (cars) => cars.forEach(({ reaction }) => reaction && seen.add(reaction.mood)));
      return seen;
    };
    expect(moods("siren")).toContain("wait");
    expect(moods("classic")).not.toContain("wait");
  });
});

describe("in a race", () => {
  const honkThrough = (setup: Partial<RaceSetup>, isHeld = true): RaceEvent[] => {
    const race = hillCourse(hill, false).makeRace({ traffic: "heavy", ...setup });
    const events: RaceEvent[] = [];
    for (let i = 0; i < 1500; i++) events.push(...race.update(FRAME, { ...race.demoInput(FRAME), horn: isHeld && i % 200 > 150 }));
    return events;
  };
  const isAccident = (event: RaceEvent) => event.type === "traffic-hit" && event.racerId === undefined;

  test("the train horn causes accidents and the classic one gets answers", () => {
    const drives = ["comet", "hauler"].flatMap((carId) => (["street", "fast", "extreme"] as const).map((speed) => ({ carId, speed, horn: "train" }) as const));
    const quiet = drives.flatMap((setup) => honkThrough(setup, false));
    const loud = drives.flatMap((setup) => honkThrough(setup));
    expect(loud.filter(isAccident).length).toBeGreaterThan(quiet.filter(isAccident).length);
    expect(quiet.some(({ type }) => type === "honk-back")).toBe(false);
    expect(honkThrough({ horn: "classic" }).some(({ type }) => type === "honk-back")).toBe(true);
  });

  test("the siren runs from the start and stops at the finish", () => {
    const race = hillCourse(hill, false).makeRace({ carId: "patrol", speed: "extreme" });
    race.update(FRAME, NO_INPUT);
    expect(race.player.vehicle.isSounding).toBe(true);
    while (race.phase !== "finished") race.update(FRAME, race.demoInput(FRAME));
    race.update(FRAME, NO_INPUT);
    expect(race.player.vehicle.isSounding).toBe(false);
  });
});
