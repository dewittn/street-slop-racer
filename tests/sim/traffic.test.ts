import { beforeAll, describe, expect, test } from "bun:test";
import settings from "../../config/traffic.json";
import physics from "../../config/physics.json";
import type { TrafficLevel } from "../../src/course/types";
import { CAR_LENGTH_M, type TrafficDriver } from "../../src/sim/traffic-driver";
import { TrafficFlow } from "../../src/sim/traffic-flow";
import { RoadLocator } from "../../src/sim/road-locator";
import { LaneMap } from "../../src/sim/traffic-lanes";
import { Traffic } from "../../src/sim/traffic";
import type { City } from "../../src/world/city";
import type { RoadEdge } from "../../src/world/road-network";
import { crossroads, flatCity, way } from "../flat-world";
import { loadRussianHill } from "../russian-hill";

const STEP = physics.stepSeconds;
const NO_CLOSURES: ReadonlySet<number> = new Set();
const VIEWER = { x: 180, z: 60, heading: 0 };
const IN_VIEW_COSINE = 0.5;
const CLOSE_M = 150;
let hill: City;
let highway: City;

beforeAll(async () => {
  hill = await loadRussianHill();
  const [south, north] = [470, -470];
  const freeway = { highway: "motorway", oneway: "yes", lanes: "4", name: "Bay Freeway" };
  const ends = [{ x: 0, z: south, node: 1 }, { x: 0, z: north, node: 2 }, { x: -60, z: north, node: 3 }, { x: -60, z: south, node: 4 }];
  const turn = (id: number, from: number, to: number, bend: number) => way(id, freeway, [ends[from], { x: -30, z: bend, node: id * 10 }, ends[to]]);
  highway = flatCity([way(1, freeway, [ends[0], ends[1]]), way(2, freeway, [ends[2], ends[3]]), turn(3, 1, 2, north - 20), turn(4, 3, 0, south + 20)], []);
});

function drive(traffic: Traffic, seconds: number, each: (time: number) => void = () => undefined, viewer = VIEWER): void {
  for (let step = 0; step * STEP < seconds; step++) {
    traffic.update(STEP, step * STEP, [viewer], []);
    each(step * STEP);
  }
}

const kindsNear = (cars: readonly TrafficDriver[], kinds: readonly string[]) => cars.filter((car) => car.isInLane && kinds.includes(car.leg.lane.edge.kind));

function overlapping(cars: readonly TrafficDriver[]): number {
  let pairs = 0;
  cars.forEach((a, i) => {
    for (const b of cars.slice(i + 1)) {
      if (Math.abs(a.x - b.x) > CAR_LENGTH_M || Math.abs(a.z - b.z) > CAR_LENGTH_M || Math.abs(a.y - b.y) > 2) continue;
      const [sin, cos] = [Math.sin(a.heading), Math.cos(a.heading)];
      const along = Math.abs((b.x - a.x) * sin - (b.z - a.z) * cos);
      const across = Math.abs((b.x - a.x) * cos + (b.z - a.z) * sin);
      if (along < CAR_LENGTH_M - 0.8 && across < 1.4) pairs++;
    }
  });
  return pairs;
}

describe("traffic for two people far apart", () => {
  test("fills the streets around both of them", () => {
    const viewers = [VIEWER, { x: -420, z: -380, heading: 0 }];
    const traffic = new Traffic(hill, "heavy", NO_CLOSURES, viewers);
    for (let step = 0; step < 5 / STEP; step++) traffic.update(STEP, step * STEP, viewers, []);
    for (const viewer of viewers) {
      expect(traffic.cars.filter(({ x, z }) => Math.hypot(x - viewer.x, z - viewer.z) < CLOSE_M).length).toBeGreaterThan(3);
    }
  });
});

describe("how many cars a road holds", () => {
  const SIZES = ["residential", "tertiary", "secondary", "primary"] as const;

  test.each(["light", "heavy"] as const)("the bigger the street, the more cars a lane holds in %s traffic", (level) => {
    const flow = new TrafficFlow(level, hill);
    const perLane = SIZES.map((kind) => flow.carsPerLaneKm({ kind } as RoadEdge));
    expect(perLane).toEqual([...perLane].sort((a, b) => a - b));
    expect(perLane[3]).toBeGreaterThan(perLane[0] * 3);
  });

  test("no level goes over its limit, and none is empty", () => {
    for (const level of ["none", "light", "heavy"] as TrafficLevel[]) {
      const { cars } = new Traffic(highway, level, NO_CLOSURES, [VIEWER]);
      expect(cars.length).toBeLessThanOrEqual(settings.levels[level].maxCars);
      expect(cars.length > 0).toBe(level !== "none");
    }
  });
});

describe("rush hour on a highway", () => {
  const viewer = { x: 0, z: 200, heading: 0 };

  test("is slow and dense, with some lanes faster than others", () => {
    const traffic = new Traffic(highway, "heavy", NO_CLOSURES, [viewer]);
    drive(traffic, 20, undefined, viewer);
    const { cars } = traffic;
    const speeds = cars.map(({ speed }) => speed).sort((a, b) => a - b);
    const mean = speeds.reduce((total, speed) => total + speed, 0) / speeds.length;
    expect(cars.length).toBeGreaterThan(200);
    expect(mean).toBeLessThan(7);
    expect(speeds[Math.floor(speeds.length * 0.95)] - speeds[Math.floor(speeds.length * 0.05)]).toBeGreaterThan(3);
  });

  test("flows freely in light traffic", () => {
    const traffic = new Traffic(highway, "light", NO_CLOSURES, [viewer]);
    drive(traffic, 20, undefined, viewer);
    const { cars } = traffic;
    expect(cars.length).toBeLessThan(120);
    expect(cars.reduce((total, { speed }) => total + speed, 0) / cars.length).toBeGreaterThan(18);
  });

  test("leaves a way through for a car", () => {
    const traffic = new Traffic(highway, "heavy", NO_CLOSURES, [viewer]);
    const { halfWidth } = highway.network.edges[0];
    let [open, sections] = [0, 0];
    const look = () => {
      const cars = traffic.cars.filter(({ x }) => x > -12);
      for (let z = 150; z > -350; z -= 5) {
        const beside = cars.filter((car) => Math.abs(car.z - z) < CAR_LENGTH_M);
        sections++;
        for (let x = 0.95 - halfWidth; x <= halfWidth - 0.95; x += 0.1) {
          if (!beside.every((car) => Math.abs(car.x - x) >= 1.9)) continue;
          open++;
          break;
        }
      }
    };
    let next = 0;
    drive(traffic, 30, (time) => {
      if (time < next) return;
      next += 3;
      look();
    }, viewer);
    expect(open / sections).toBeGreaterThan(0.97);
  });
});

test("a trunk road without crossings crawls like a motorway, and one with crossings does not", () => {
  const flow = new TrafficFlow("heavy", hill);
  const trunk = { kind: "trunk", isHighway: false } as RoadEdge;
  expect(flow.isJammed({ ...trunk, isHighway: true })).toBe(true);
  expect(flow.isJammed(trunk)).toBe(false);
  expect(new TrafficFlow("light", hill).isJammed({ ...trunk, isHighway: true })).toBe(false);
});

test("cars under a bridge stay on their street, and cars on it stay on the deck", () => {
  const freeway = { highway: "motorway", oneway: "yes", lanes: "3" };
  const [south, north] = [{ x: 0, z: 60, node: 3 }, { x: 0, z: -60, node: 4 }];
  const [start, end] = [{ x: 0, z: 440, node: 1 }, { x: 0, z: -440, node: 2 }];
  const back = [end, { x: -60, z: -460, node: 7 }, { x: -120, z: -440, node: 8 }, { x: -120, z: 440, node: 10 }, { x: -60, z: 460, node: 11 }, start];
  const city = flatCity(
    [
      way(1, freeway, [start, south]),
      way(2, { ...freeway, bridge: "yes", layer: "1" }, [south, { x: 0, z: 0, node: 9 }, north]),
      way(3, freeway, [north, end]),
      way(4, freeway, back),
      way(5, { highway: "primary", lanes: "4" }, [{ x: -80, z: 0, node: 5 }, { x: 400, z: 0, node: 6 }]),
    ],
    [],
  );
  const locator = new RoadLocator(city);
  const viewer = { x: 60, z: 0, heading: -Math.PI / 2 };
  const traffic = new Traffic(city, "heavy", NO_CLOSURES, [viewer]);
  const under = new Set<number>();
  const above = new Set<number>();
  let farthestOff = 0;
  drive(traffic, 20, () => {
    for (const car of traffic.cars) {
      if (!car.isInLane || Math.abs(car.x) > 6 || Math.abs(car.z) > 12) continue;
      const { edge } = car.leg.lane;
      farthestOff = Math.max(farthestOff, Math.abs(car.y - locator.heightOn(edge, edge.line.nearest(car).s)));
      (edge.isBridge ? above : under).add(car.id);
    }
  }, viewer);
  expect(under.size).toBeGreaterThan(3);
  expect(above.size).toBeGreaterThan(3);
  expect(farthestOff).toBeLessThan(0.3);
});

test("a one-way road too narrow for its lanes keeps the inner one free", () => {
  const lanesWith = (halfWidth: number, drivingSide: City["drivingSide"]) => {
    const edge = { ...highway.network.edges[0], halfWidth };
    return new LaneMap({ ...highway, drivingSide }, NO_CLOSURES, () => 1).lanesOf(edge).map(({ index }) => index);
  };
  expect(lanesWith(6.8, "right")).toEqual([0, 1, 2, 3]);
  expect(lanesWith(5.6, "right")).toEqual([1, 2, 3]);
  expect(lanesWith(5.6, "left")).toEqual([0, 1, 2]);
});

describe("rush hour in the streets", () => {
  test("queues are already waiting at red lights when you arrive", () => {
    const { cars } = new Traffic(hill, "heavy", NO_CLOSURES, [VIEWER]);
    const waiting = cars.filter((car) => car.speed < 1 && hill.signals.junctions.has(car.leg.lane.endNode));
    const queues = new Map<number, number>();
    for (const { leg } of waiting) queues.set(leg.lane.id, (queues.get(leg.lane.id) ?? 0) + 1);
    expect(Math.max(...queues.values())).toBeGreaterThanOrEqual(3);
  });

  test("main streets hold more cars than side streets", () => {
    const { cars } = new Traffic(hill, "heavy", NO_CLOSURES, [VIEWER]);
    const lengthOf = (kinds: readonly string[]) =>
      hill.network.edges
        .filter(({ kind, line }) => kinds.includes(kind) && Math.hypot(line.at(line.length / 2).x - VIEWER.x, line.at(line.length / 2).z - VIEWER.z) < 260)
        .reduce((total, { line }) => total + line.length, 0);
    const density = (kinds: readonly string[]) => kindsNear(cars, kinds).length / lengthOf(kinds);
    expect(density(["primary", "secondary", "tertiary"])).toBeGreaterThan(density(["residential"]) * 1.5);
  });

  test("cars never overlap, never appear in view, and nobody waits for ever", () => {
    const traffic = new Traffic(hill, "heavy", NO_CLOSURES, [VIEWER]);
    let known = new Set(traffic.cars.map(({ id }) => id));
    let [appeared, overlaps, samples] = [0, 0, 0];
    drive(traffic, 90, (time) => {
      for (const car of traffic.cars) if (!known.has(car.id) && isInPlainSight(car)) appeared++;
      if (traffic.cars.some(({ id }) => !known.has(id))) known = new Set(traffic.cars.map(({ id }) => id));
      if (Math.round(time / STEP) % 120 !== 0) return;
      overlaps += overlapping(traffic.cars);
      samples++;
    });
    expect(appeared).toBe(0);
    expect(overlaps / samples).toBeLessThan(0.5);
    expect(traffic.cars.filter(({ waited }) => waited > settings.runRedAfterSeconds).length).toBeLessThan(traffic.cars.length * 0.04);
  }, 20000);

  test("comes out the same every time", () => {
    const places = () => {
      const traffic = new Traffic(hill, "heavy", NO_CLOSURES, [VIEWER]);
      drive(traffic, 6);
      return traffic.cars.map(({ id, x, z }) => [id, x, z]);
    };
    expect(places()).toEqual(places());
  });
});

describe("a crossing without signals", () => {
  test("lets everybody through", () => {
    const city = flatCity(crossroads().elements as ReturnType<typeof way>[], []);
    const viewer = { x: 0, z: 120, heading: 0 };
    const traffic = new Traffic(city, "heavy", NO_CLOSURES, [viewer]);
    const crossed = new Set<number>();
    const startedSouth = new Set(traffic.cars.filter(({ z }) => z > 20).map(({ id }) => id));
    drive(traffic, 60, () => {
      for (const { id, z } of traffic.cars) if (startedSouth.has(id) && z < -20) crossed.add(id);
    }, viewer);
    expect(crossed.size).toBeGreaterThan(3);
    expect(Math.max(...traffic.cars.map(({ waited }) => waited))).toBeLessThan(settings.forgetStuckSeconds);
  });
});

function isInPlainSight({ x, z }: TrafficDriver): boolean {
  const [dx, dz] = [x - VIEWER.x, z - VIEWER.z];
  const gap = Math.hypot(dx, dz);
  return gap < CLOSE_M && (dx * Math.sin(VIEWER.heading) - dz * Math.cos(VIEWER.heading)) / gap > IN_VIEW_COSINE;
}
