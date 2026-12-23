import { beforeAll, describe, expect, test } from "bun:test";
import { planRoute, snapToRoad } from "../../src/course/planner";
import type { Anchor, Route } from "../../src/course/types";
import { Trip } from "../../src/navigation/trip";
import { WayFinder } from "../../src/navigation/way-finder";
import type { Racer } from "../../src/sim/types";
import type { City } from "../../src/world/city";
import { cityOfBlocks } from "../flat-blocks";
import { way } from "../flat-world";
import { FRAME, hillCourse } from "../hill-race";
import { loadRussianHill } from "../russian-hill";

const NORTH = 0;
const EAST = Math.PI / 2;
const NONE = new Set<number>();
const blocks = cityOfBlocks();

function courseOn(city: City, isOpen = false, isCircuit = false): Route {
  const at = (x: number, z: number) => snapToRoad(city.network, { x, z }) as Anchor;
  const stops = isCircuit ? [at(100, 50)] : [];
  const { route, problem } = planRoute(city.network, { isCircuit, isOpen, usesStops: true, laps: 2, start: at(-190, 0), finish: at(190, 0), stops, closedEdges: NONE });
  if (!route) throw new Error(problem);
  return route;
}

function racer(city: City, x: number, z: number, heading = EAST, extra: Partial<Racer> = {}): Racer {
  return { nextGate: 1, isWrecked: false, vehicle: { x, z, heading, y: city.ground.terrain.at(x, z) }, ...extra } as Racer;
}

function tripFrom(player: Racer, route = courseOn(blocks), city = blocks, closed: ReadonlySet<number> = NONE): Trip {
  const trip = new Trip(city, route, closed);
  trip.plan(player);
  return trip;
}

const isOff = (city: City, player: Racer) => tripFrom(player, courseOn(city), city).isOffCourse;

describe("the way back to a marked course", () => {
  test("leads from the car to the next checkpoint, by road", () => {
    const route = courseOn(blocks);
    const [, gate] = route.gates;
    const trip = tripFrom(racer(blocks, -50, -100), route);
    const end = trip.way!.at(trip.way!.length);
    expect(trip.isOffCourse).toBe(true);
    expect(trip.way!.points[0]).toMatchObject({ x: expect.closeTo(-50, 0), z: expect.closeTo(-100, 0) });
    expect(Math.hypot(end.x - gate.x, end.z - gate.z)).toBeLessThan(5);
    expect(trip.metresLeft).toBeGreaterThan(100);
  });

  test("isn't there while the car is on the course, from the grid to the finish", () => {
    const route = courseOn(blocks);
    for (let s = 0; s <= route.line.length; s += 5) {
      const { x, z } = route.line.at(s);
      const trip = tripFrom(racer(blocks, x, z), route);
      expect([s, trip.isOffCourse, trip.way]).toEqual([s, false, undefined]);
    }
  });

  test("starts only once the car is clearly down a side street", () => {
    expect(isOff(blocks, racer(blocks, 0, -20, NORTH))).toBe(false);
    expect(isOff(blocks, racer(blocks, 0, -40, NORTH))).toBe(true);
  });

  test("isn't there after the finish, or in an open race", () => {
    expect(tripFrom(racer(blocks, 0, -100, EAST, { finishTime: 40 }))).toMatchObject({ isOffCourse: false, way: undefined });
    const open = tripFrom(racer(blocks, 0, -100), courseOn(blocks, true));
    expect(open.isOffCourse).toBe(false);
    expect(open.way).toBeDefined();
  });

  test("works on a circuit too", () => {
    const circuit = courseOn(blocks, false, true);
    const { x, z } = circuit.line.at(circuit.line.length / 2);
    expect(tripFrom(racer(blocks, x, z), circuit).isOffCourse).toBe(false);
    expect(tripFrom(racer(blocks, 0, -200), circuit).way).toBeDefined();
  });

  test("says the car is off the course even when closed streets leave no way back", () => {
    const column = blocks.network.edges.filter(({ name }) => name.startsWith("Column")).map(({ id }) => id);
    expect(tripFrom(racer(blocks, 0, -100), courseOn(blocks), blocks, new Set(column))).toMatchObject({ isOffCourse: true, way: undefined });
  });
});

describe("another street close to the course", () => {
  const beside = (name: string) => way(50, { highway: "residential", name }, [{ x: -140, z: -18, node: 501 }, { x: 140, z: -18, node: 502 }]);

  test("isn't the course, however near it is", () => {
    const city = cityOfBlocks(undefined, [beside("Back Lane")]);
    expect(isOff(city, racer(city, -50, -18))).toBe(true);
    expect(isOff(city, racer(city, -50, 0))).toBe(false);
  });

  test("is the course when it's the other side of the same street", () => {
    const city = cityOfBlocks(undefined, [beside("Row 2")]);
    expect(isOff(city, racer(city, -50, -18))).toBe(false);
  });

  test("isn't the course when it's a bridge over it", () => {
    const ends = [{ x: -40, z: -190, node: 601 }, { x: -40, z: -90, node: 602 }, { x: -40, z: 90, node: 603 }, { x: -40, z: 190, node: 604 }];
    const ramps = [way(61, { highway: "primary", name: "Skyway" }, ends.slice(0, 2)), way(63, { highway: "primary", name: "Skyway" }, ends.slice(2))];
    const city = cityOfBlocks(undefined, [...ramps, way(62, { highway: "primary", name: "Skyway", bridge: "yes", layer: "1" }, ends.slice(1, 3))]);
    const above = racer(city, -40, 0, NORTH);
    above.vehicle.y = city.ground.heightAt(-40, 0, Infinity);
    expect(above.vehicle.y - city.ground.terrain.at(-40, 0)).toBeGreaterThan(4);
    expect(isOff(city, above)).toBe(true);
    expect(isOff(city, racer(city, -40, 0))).toBe(false);
  });
});

describe("a whole race on a marked course", () => {
  let city: City;
  beforeAll(async () => {
    city = await loadRussianHill();
  });

  test("is never called off the course", () => {
    const { route, makeRace } = hillCourse(city, false);
    const race = makeRace({ rivals: 5 });
    const finder = new WayFinder(city, NONE);
    let looks = 0;
    for (let i = 0; i < 9000 && race.phase !== "finished"; i++) {
      race.update(FRAME, race.demoInput(FRAME));
      if (i % 20 > 0) continue;
      looks++;
      expect(finder.isOnCourse(race.player.vehicle, route)).toBe(true);
    }
    expect(race.phase).toBe("finished");
    expect(looks).toBeGreaterThan(60);
  });
});
