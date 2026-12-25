import { beforeAll, describe, expect, test } from "bun:test";
import physics from "../../config/physics.json";
import { requestDerby } from "../../src/course/derby";
import type { Race } from "../../src/sim/race";
import type { TrafficDriver } from "../../src/sim/traffic-driver";
import type { RaceEvent } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import type { City } from "../../src/world/city";
import type { ParkedCar } from "../../src/world/parked-cars";
import { FRAME, gameOn, hillCourse, streetsOf, type HillCourse } from "../hill-race";
import { loadRussianHill } from "../russian-hill";

const LEVEL = 0.03;
const RUN_UP_M = 5.5;
const { parkedHoldsBelow } = physics.collision;
let city: City;
let course: HillCourse;
let target: ParkedCar;

beforeAll(async () => {
  city = await loadRussianHill();
  course = hillCourse(city, false);
  const level: ParkedCar[] = [];
  city.parked.forEachNear(0, 0, 500, (car) => {
    if (car.kind === "sedan" && Math.abs(car.pitch) + Math.abs(car.roll) < LEVEL) level.push(car);
  });
  const roomOf = (car: ParkedCar) => {
    let nearest = Infinity;
    city.parked.forEachNear(car.x, car.z, 30, ({ id, x, z }) => (nearest = id === car.id ? nearest : Math.min(nearest, Math.hypot(x - car.x, z - car.z))));
    return nearest;
  };
  target = level.sort((a, b) => roomOf(b) - roomOf(a))[0];
});

function racing({ makeRace } = course): Race {
  const race = makeRace();
  while (race.phase === "countdown") race.update(FRAME, NO_INPUT);
  return race;
}

function aimAt({ x, y, z, heading }: ParkedCar, race: Race, speed: number): void {
  const [dirX, dirZ] = [Math.sin(heading), -Math.cos(heading)];
  Object.assign(race.player.vehicle, { x: x - dirX * RUN_UP_M, z: z - dirZ * RUN_UP_M, y, heading, vx: dirX * speed, vz: dirZ * speed, yawRate: 0 });
}

function run(race: Race, seconds: number): RaceEvent[] {
  return Array.from({ length: Math.round(seconds / FRAME) }, () => race.update(FRAME, NO_INPUT)).flat();
}

describe("driving into a parked car", () => {
  test("hard sends it flying, even with no traffic about", () => {
    const race = racing();
    expect(race.traffic).toHaveLength(0);
    aimAt(target, race, 25);
    const events = run(race, 3);
    expect(events).toContainEqual({ type: "unpark", propId: target.id });
    expect(race.brokenProps.has(target.id)).toBe(true);
    const thrown = race.traffic.find(({ kind, paint }) => kind === target.kind && paint === target.paint)!;
    expect(thrown.isWrecked).toBe(true);
    expect(Math.hypot(thrown.x - target.x, thrown.z - target.z)).toBeGreaterThan(2);
    run(race, 8);
    expect(thrown.speed).toBeLessThan(0.5);
  });

  test("gently stops you, and it stays where it is", () => {
    const race = racing();
    aimAt(target, race, parkedHoldsBelow - 0.5);
    const events = run(race, 2);
    expect(events.filter(({ type }) => type === "unpark")).toEqual([]);
    expect(race.brokenProps.has(target.id)).toBe(false);
    expect(race.player.car.speed).toBeLessThan(1);
    expect(Math.hypot(race.player.vehicle.x - target.x, race.player.vehicle.z - target.z)).toBeGreaterThan(3.5);
  });

  test("costs no speed when you drive straight through cars", () => {
    const speedAfter = (bounces: boolean) => {
      const race = racing();
      race.bouncesOffCars = bounces;
      aimAt(target, race, 25);
      run(race, 0.25);
      expect(race.brokenProps.has(target.id)).toBe(true);
      return race.player.car.speed;
    };
    expect(speedAfter(false)).toBeGreaterThan(speedAfter(true) + 2);
  });

  test("scores nothing in a Demolition Derby, but the pile-up it starts is yours", () => {
    const race = racing(gameOn(city, requestDerby(streetsOf(city))!));
    aimAt(target, race, 25);
    const events = run(race, 0.3);
    expect(events.some(({ type }) => type === "unpark")).toBe(true);
    expect(events.filter(({ type }) => type === "ram" || type === "near-miss")).toEqual([]);
    expect((race.traffic as readonly TrafficDriver[]).find(({ wasParked }) => wasParked)?.wreckedBy).toBe(0);
  });
});
