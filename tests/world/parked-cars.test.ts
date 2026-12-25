import { beforeAll, describe, expect, test } from "bun:test";
import settings from "../../config/parking.json";
import { BuildingIndex } from "../../src/world/building-index";
import { collideBodies } from "../../src/sim/collision";
import type { City } from "../../src/world/city";
import { clearHalfWidth, kerbParkingOn, PARKED_HALF_WIDTH_M } from "../../src/world/kerbs";
import { cityFor, type ParkedCar } from "../../src/world/parked-cars";
import { junctionRadius } from "../../src/world/road-network";
import { isAisle, stallLines } from "../../src/world/stalls";
import { flatCity, square, way } from "../flat-world";
import { loadRussianHill } from "../russian-hill";

const EVERYWHERE_M = 720;
let hill: City;
let cars: ParkedCar[];

function parkedIn({ parked }: City, x = 0, z = 0, radius = EVERYWHERE_M): ParkedCar[] {
  const found: ParkedCar[] = [];
  parked.forEachNear(x, z, radius, (car) => found.push(car));
  return found.sort((a, b) => a.id - b.id);
}

function streetWith(tags: Record<string, string>): City {
  const street = way(1, { highway: "residential", name: "Main Street", ...tags }, [{ x: 0, z: 240, node: 1 }, { x: 0, z: -240, node: 2 }]);
  const houses = Array.from({ length: 20 }, (_, i) => [square(100 + i, { building: "yes" }, { x: 9, z: i * 20 - 200 }, 12), square(200 + i, { building: "yes" }, { x: -21, z: i * 20 - 200 }, 12)]);
  return flatCity([street], houses.flat());
}

beforeAll(async () => {
  hill = await loadRussianHill();
  cars = parkedIn(hill);
});

describe("cars parked on Russian Hill", () => {
  const streetOf = (car: ParkedCar) => hill.roads.hitsNear(car, 10).find(({ edge, distance }) => distance < edge.halfWidth)?.edge;

  test("each have their own number", () => {
    expect(new Set(cars.map(({ id }) => id)).size).toBe(cars.length);
  });

  test("are a few on each side street, and none on main streets", () => {
    const streets = cars.flatMap((car) => streetOf(car) ?? []);
    expect(streets.filter(({ kind }) => kind !== "residential")).toEqual([]);
    const length = hill.network.edges.filter(({ kind }) => kind === "residential").reduce((sum, { line }) => sum + line.length, 0);
    const per100M = (streets.length / length) * 100;
    expect(per100M).toBeGreaterThan(1);
    expect(per100M).toBeLessThan(4);
  });

  test("leave most of a car park empty", () => {
    const bays = hill.paths.filter(isAisle).reduce((sum, path) => sum + (stallLines(path).length - 1) * 2, 0);
    const taken = cars.filter((car) => !streetOf(car)).length;
    expect(taken).toBeGreaterThan(bays * 0.1);
    expect(taken).toBeLessThan(bays * 0.35);
  });

  test("are the same in light and heavy traffic, and gone without any", () => {
    for (const traffic of ["light", "heavy"] as const) expect(parkedIn(cityFor({ traffic }, hill))).toEqual(cars);
    expect(parkedIn(cityFor({ traffic: "none" }, hill))).toEqual([]);
  });

  test("are the same whichever way you arrive, and on every computer", async () => {
    const other = await loadRussianHill();
    const spot = cars[Math.floor(cars.length / 2)];
    const nearby = parkedIn(other, spot.x, spot.z, 150);
    expect(nearby.length).toBeGreaterThan(3);
    expect(nearby).toEqual(parkedIn(hill, spot.x, spot.z, 150));
    expect(parkedIn(other)).toEqual(cars);
  });

  test("leave lanes, junctions and walls alone", () => {
    const buildings = new BuildingIndex(hill.buildings);
    for (const car of cars) {
      expect(buildings.isClearOf(car, PARKED_HALF_WIDTH_M / 2)).toBe(true);
      for (const { edge, distance, s } of hill.roads.hitsNear(car, 10)) {
        if (distance > edge.halfWidth) continue;
        expect(distance).toBeGreaterThan(clearHalfWidth(edge, "right") - 0.2);
        const gap = Math.min(s - junctionRadius(hill.network, edge.from), edge.line.length - junctionRadius(hill.network, edge.to) - s);
        expect(gap).toBeGreaterThan(settings.kerb.junctionGapM - 1);
      }
    }
  });

  test("don't stand in each other", () => {
    const still = ({ x, y, z, heading }: ParkedCar) => ({ x, y, z, heading, vx: 0, vz: 0, yawRate: 0 });
    const heft = { mass: 1400, steadiness: 0 };
    const touches = (car: ParkedCar, other: ParkedCar) => other.id > car.id && collideBodies(still(car), heft, still(other), heft) !== undefined;
    const touching = cars.flatMap((car) => parkedIn(hill, car.x, car.z, 6).filter((other) => touches(car, other)));
    expect(touching).toEqual([]);
  });
});

describe("the kerb of a street", () => {
  test("has cars facing the way that side drives", () => {
    const found = parkedIn(streetWith({}));
    expect(found.length).toBeGreaterThan(3);
    for (const { x, heading } of found) expect(Math.cos(heading) * Math.sign(x)).toBeGreaterThan(0.99);
  });

  test("has every car facing along a one-way street", () => {
    const found = parkedIn(streetWith({ oneway: "yes" }));
    expect(found.length).toBeGreaterThan(3);
    for (const { heading } of found) expect(Math.cos(heading)).toBeGreaterThan(0.99);
  });

  test("stays empty where there is no room", () => {
    const edge = hill.network.edges.find((street) => kerbParkingOn(street, "right"))!;
    expect(kerbParkingOn({ ...edge, halfWidth: 2.6 }, "right")).toBeUndefined();
    expect(clearHalfWidth({ ...edge, halfWidth: 2.6 }, "right")).toBe(2.6);
    expect(kerbParkingOn({ ...edge, isBridge: true }, "right")).toBeUndefined();
  });

  test("stays empty on a main street, which leaves its whole width to drive on", () => {
    const main = streetWith({ highway: "tertiary" });
    expect(parkedIn(main)).toEqual([]);
    const [edge] = main.network.edges;
    expect(clearHalfWidth(edge, "right")).toBe(edge.halfWidth);
  });
});
