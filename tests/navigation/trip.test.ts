import { describe, expect, test } from "bun:test";
import settings from "../../config/big-map.json";
import type { Gate, Route } from "../../src/course/types";
import type { Point } from "../../src/geo/projection";
import { Trip } from "../../src/navigation/trip";
import type { Racer } from "../../src/sim/types";
import { cityOfBlocks } from "../flat-blocks";

const { straySeconds, retrySeconds } = settings.way;
const NORTH = 0;
const EAST = Math.PI / 2;
const city = cityOfBlocks();
const FREE = { isOpen: true, isFree: true, gates: [] } as unknown as Route;

function player(x: number, z: number, heading = NORTH, extra: Partial<Racer> = {}): Racer {
  return { nextGate: 1, isWrecked: false, vehicle: { x, z, heading, y: city.ground.heightAt(x, z, Infinity) }, ...extra } as Racer;
}

function gateAt(x: number, z: number, kind: Gate["kind"]): Gate {
  const [hit] = city.roads.hitsNear({ x, z }, 20);
  return { x, z, kind, edgeId: hit.edge.id } as Gate;
}

function tripTo(goal: Point, from = player(0, 50)): Trip {
  const trip = new Trip(city, FREE, new Set());
  expect(trip.headTo(goal, from)).toBe(true);
  return trip;
}

const endOf = (trip: Trip) => trip.way?.at(trip.way.length);

describe("a destination in a free drive", () => {
  test("has a way, a distance and an end", () => {
    const trip = tripTo({ x: 100, z: -150 });
    expect(trip.destination?.name).toBe("Column 3");
    expect(trip.metresLeft).toBeGreaterThan(270);
    expect(endOf(trip)).toMatchObject({ x: expect.closeTo(100, 0), z: expect.closeTo(-150, 0) });
  });

  test("the way behind the car goes away", () => {
    const trip = tripTo({ x: 0, z: -180 });
    const { way } = trip;
    trip.follow(player(0, -50), 0.1);
    expect(trip.way).toBe(way);
    expect(trip.metresLeft).toBeCloseTo(130, 0);
    expect(trip.wayAhead()[0].z).toBeCloseTo(-50, 0);
    expect(trip.wayAhead(40).at(-1)?.z).toBeCloseTo(-90, 0);
  });

  test("a new way is found after leaving the old one, but not straight away", () => {
    const trip = tripTo({ x: 0, z: -180 });
    const { way } = trip;
    const strayed = player(80, 0, EAST);
    trip.follow(strayed, straySeconds / 2);
    expect(trip.way).toBe(way);
    trip.follow(strayed, retrySeconds);
    expect(trip.way).not.toBe(way);
    expect(trip.way?.points[0].x).toBeCloseTo(80, 0);
    expect(endOf(trip)?.z).toBeCloseTo(-180, 0);
  });

  test("turning round finds a new way too", () => {
    const trip = tripTo({ x: 0, z: -180 }, player(0, 190));
    const { way } = trip;
    trip.follow(player(0, 100), retrySeconds);
    expect(trip.way).toBe(way);
    trip.follow(player(0, 170, Math.PI), 0.1);
    expect(trip.way).not.toBe(way);
  });

  test("a wreck changes nothing", () => {
    const trip = tripTo({ x: 0, z: -180 });
    const { way } = trip;
    trip.follow(player(150, 150, NORTH, { isWrecked: true }), retrySeconds * 2);
    expect(trip.way).toBe(way);
  });

  test("arriving reports the place once and clears it", () => {
    const trip = tripTo({ x: 0, z: -180 });
    expect(trip.follow(player(0, -100), 0.1)).toBeUndefined();
    expect(trip.follow(player(0, -170), 0.1)?.name).toBe("Column 2");
    expect(trip.destination).toBeUndefined();
    expect(trip.wayAhead()).toEqual([]);
    expect(trip.follow(player(0, -170), 0.1)).toBeUndefined();
  });

  test("can be cleared, and a spot without a street changes nothing", () => {
    const trip = tripTo({ x: 0, z: -180 });
    expect(trip.headTo({ x: 5000, z: 5000 }, player(0, 50))).toBe(false);
    expect(trip.destination).toBeDefined();
    trip.clear();
    expect([trip.destination, trip.way, trip.metresLeft]).toEqual([undefined, undefined, undefined]);
  });
});

describe("the way in a race", () => {
  const gates = [gateAt(0, 150, "start"), gateAt(100, 50, "checkpoint"), gateAt(-100, -150, "finish")];
  const open = { isOpen: true, gates } as Route;

  test("leads to the next checkpoint, then to the finish", () => {
    const trip = new Trip(city, open, new Set());
    trip.plan(player(0, 150));
    expect(endOf(trip)?.x).toBeCloseTo(100, 0);
    trip.plan(player(100, 40, NORTH, { nextGate: 2 }));
    expect(endOf(trip)).toMatchObject({ x: expect.closeTo(-100, 0), z: expect.closeTo(-150, 0) });
  });

  test("ends with the race, and marked routes have none", () => {
    const trip = new Trip(city, open, new Set());
    trip.plan(player(0, 150, NORTH, { nextGate: 2, finishTime: 30 }));
    expect(trip.way).toBeUndefined();
    const marked = new Trip(city, { ...open, isOpen: false }, new Set());
    marked.plan(player(0, 150));
    expect(marked.way).toBeUndefined();
  });

  test("destinations are only for free drives", () => {
    const trip = new Trip(city, open, new Set());
    expect(trip.headTo({ x: 0, z: 0 }, player(0, 150))).toBe(false);
    expect(trip.destination).toBeUndefined();
  });
});
