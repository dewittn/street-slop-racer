import { describe, expect, test } from "bun:test";
import scenery from "../../config/scenery.json";
import { findCar } from "../../src/sim/cars";
import { RoadFeel } from "../../src/sim/road-feel";
import { NO_INPUT, Vehicle } from "../../src/sim/vehicle";
import type { Tags } from "../../src/world/osm";
import { besidePath, isAisle, stallLines } from "../../src/world/stalls";
import { flatCity, way } from "../flat-world";
import { loadRussianHill } from "../russian-hill";

const DT = 1 / 120;
const LOT_Z = 100;
const { kinds, stall } = scenery.paths;

function cityWith(tags: Tags) {
  const street = way(1, { highway: "residential" }, [{ x: -400, z: 0, node: 1 }, { x: 400, z: 0, node: 2 }]);
  return flatCity([street, way(2, { highway: "service", ...tags }, [{ x: -200, z: LOT_Z, node: 3 }, { x: 200, z: LOT_Z, node: 4 }])], []);
}

function isRoadAt(city: ReturnType<typeof cityWith>, x: number, z: number): boolean {
  const feel = new RoadFeel();
  feel.feel(new Vehicle(findCar("comet"), { x, z, heading: 0 }, city.ground).state, city);
  return feel.isOnRoad;
}

function speedAfter(seconds: number, city: ReturnType<typeof cityWith>, z: number): number {
  const car = new Vehicle(findCar("comet"), { x: -190, z, heading: Math.PI / 2 }, city.ground);
  const feel = new RoadFeel();
  for (let i = 0; i < seconds / DT; i++) {
    feel.feel(car.state, city);
    car.step({ ...NO_INPUT, throttle: 1 }, { ground: city.ground, isOnRoad: feel.isOnRoad }, DT);
  }
  return car.speed;
}

describe("the ground under a car", () => {
  const lot = cityWith({ service: "parking_aisle" });

  test("is as fast in a car park as on a street", () => {
    const street = speedAfter(4, lot, 0);
    expect(speedAfter(4, lot, LOT_Z)).toBe(street);
    expect(speedAfter(4, lot, LOT_Z + kinds.parking_aisle.widthM / 2 + stall.depthM / 2)).toBe(street);
    expect(speedAfter(4, lot, 60)).toBeLessThan(street * 0.8);
  });

  test("is road on a driveway, but not on a footpath or the grass beside a car park", () => {
    expect(isRoadAt(cityWith({ service: "driveway" }), 0, LOT_Z)).toBe(true);
    expect(isRoadAt(cityWith({ highway: "footway" }), 0, LOT_Z)).toBe(false);
    expect(isRoadAt(lot, 0, LOT_Z + 15)).toBe(false);
  });

  test("is road in every parking bay on Russian Hill", async () => {
    const hill = await loadRussianHill();
    const reach = kinds.parking_aisle.widthM / 2 + stall.depthM;
    const bays = hill.paths.filter(isAisle).flatMap((path) => stallLines(path).flatMap((s) => [-reach, reach].map((offset) => besidePath(path, s, offset))));
    expect(bays.length).toBeGreaterThan(100);
    expect(bays.filter(({ x, z }) => !isRoadAt(hill, x, z))).toEqual([]);
  });
});
