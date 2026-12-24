import { beforeAll, describe, expect, test } from "bun:test";
import physics from "../../config/physics.json";
import settings from "../../config/traffic.json";
import type { TrafficLevel } from "../../src/course/types";
import { Traffic } from "../../src/sim/traffic";
import { CAR_LENGTH_M, type TrafficDriver } from "../../src/sim/traffic-driver";
import type { Roadblock } from "../../src/sim/traffic-lanes";
import type { City } from "../../src/world/city";
import { flatCity, way } from "../flat-world";

const STEP = physics.stepSeconds;
const NEARBY = { x: 0, z: 150, heading: 0 };
const FAR_AWAY = { x: 0, z: -480, heading: 0 };
const CRASH_Z = 100;
const HALF_WIDTH_M = settings.wreck.halfWidthM;
let street: City;
let avenue: City;

beforeAll(() => {
  const cityWith = (lanes: string) => {
    const middle = { x: 0, z: 0, node: 1 };
    return flatCity(
      [
        way(1, { highway: "tertiary", lanes, name: "Main Street" }, [{ x: 0, z: 490, node: 2 }, middle, { x: 0, z: -490, node: 3 }]),
        way(2, { highway: "tertiary", lanes: "2", name: "Cross Street" }, [{ x: -300, z: 0, node: 4 }, middle, { x: 300, z: 0, node: 5 }]),
      ],
      [],
    );
  };
  street = cityWith("2");
  avenue = cityWith("4");
});

class Scene {
  readonly traffic: Traffic;
  #steps = 0;

  constructor(city: City, level: TrafficLevel = "heavy") {
    this.traffic = new Traffic(city, level, new Set(), [NEARBY]);
  }

  run(seconds: number, viewer = NEARBY, each: () => void = () => undefined): void {
    for (const end = this.#steps + seconds / STEP; this.#steps < end; this.#steps++) {
      this.traffic.update(STEP, this.#steps * STEP, [viewer], []);
      each();
    }
  }

  crash(aside = 0): TrafficDriver {
    const car = this.northbound.filter(({ z }) => z > 40).sort((a, b) => Math.abs(a.z - CRASH_Z) - Math.abs(b.z - CRASH_Z))[0];
    car.wreck(5);
    Object.assign(car, { x: car.x + aside, vx: 0, vz: 0, heading: 0 });
    this.run(0.5);
    return car;
  }

  get northbound(): TrafficDriver[] {
    return this.traffic.cars.filter((car) => !car.isWrecked && Math.abs(car.x) < 8 && Math.cos(car.heading) > 0.9);
  }

  behind({ z }: TrafficDriver): TrafficDriver[] {
    return this.northbound.filter((car) => car.z > z).sort((a, b) => a.z - b.z);
  }
}

function isInside(car: TrafficDriver, wreck: TrafficDriver): boolean {
  return Math.abs(car.x - wreck.x) < 1.6 && Math.abs(car.z - wreck.z) < CAR_LENGTH_M - 0.4;
}

describe("a wreck in the road", () => {
  test("is still there after you look away, and after you drive off and come back", () => {
    const scene = new Scene(street);
    const wreck = scene.crash();
    const { x, z, heading, roll } = wreck;
    scene.run(30, { ...NEARBY, z: 60 });
    expect(scene.traffic.cars).toContain(wreck);
    scene.run(40, FAR_AWAY);
    expect(scene.traffic.cars).not.toContain(wreck);
    scene.run(1);
    expect(scene.traffic.cars.filter(({ id }) => id === wreck.id)).toEqual([wreck]);
    expect(wreck).toMatchObject({ x, z, heading, roll, isWrecked: true });
  });

  test("stops sliding before it's put aside", () => {
    const scene = new Scene(street);
    const car = scene.northbound.find(({ z }) => z > 60 && z < 200)!;
    Object.assign(car, { vx: 0, vz: -20 });
    car.wreck(5);
    scene.run(8, FAR_AWAY);
    const { x, z, speed } = car;
    expect(speed).toBe(0);
    scene.run(2);
    expect(scene.traffic.cars).toContain(car);
    expect(car).toMatchObject({ x, z });
  });

  test("holds up the cars behind it, who stop short of it and stay", () => {
    const scene = new Scene(street);
    const wreck = scene.crash();
    let inside = 0;
    scene.run(60, { ...NEARBY, z: 60 }, () => (inside += scene.behind(wreck).filter((car) => isInside(car, wreck)).length));
    const [first, second, third] = scene.behind(wreck);
    expect(inside).toBe(0);
    expect([first.speed, second.speed, third.speed]).toEqual([0, 0, 0]);
    expect(first.z - wreck.z).toBeGreaterThan(CAR_LENGTH_M);
    expect(first.z - wreck.z).toBeLessThan(CAR_LENGTH_M + 4);
    expect(first.waited).toBeGreaterThan(settings.forgetStuckSeconds);
  });

  test("leaves the street empty beyond it", () => {
    const scene = new Scene(street);
    const wreck = scene.crash();
    scene.run(40, FAR_AWAY);
    scene.run(0.5);
    expect(scene.northbound.filter(({ z }) => z < wreck.z && z > 12)).toEqual([]);
  });

  test("has a queue waiting when you come back, and a longer one the longer you were gone", () => {
    const queueAfter = (seconds: number) => {
      const scene = new Scene(street, "light");
      const wreck = scene.crash();
      scene.run(seconds, FAR_AWAY);
      scene.run(0.5);
      return scene.behind(wreck).filter(({ speed }) => speed < 1).length;
    };
    const [short, long] = [queueAfter(10), queueAfter(150)];
    expect(long).toBeGreaterThan(short);
    expect(long).toBeGreaterThan(3);
  });

  test("doesn't stop a wide street: cars change lanes and drive on", () => {
    const scene = new Scene(avenue);
    const wreck = scene.crash();
    const seenBehind = new Set<number>();
    const passed = new Set<number>();
    scene.run(40, NEARBY, () => {
      for (const { id, z } of scene.northbound) {
        if (z > wreck.z + 15) seenBehind.add(id);
        else if (z < wreck.z - 10 && seenBehind.has(id)) passed.add(id);
      }
    });
    expect(passed.size).toBeGreaterThan(5);
  });

  test("half out of the lane lets cars squeeze past without touching it", () => {
    const scene = new Scene(street);
    const wreck = scene.crash(1.4);
    const passed = new Set<number>();
    const before = new Set(scene.behind(wreck).map(({ id }) => id));
    let closest = Infinity;
    scene.run(25, NEARBY, () => {
      for (const { id, x, z } of scene.northbound) {
        if (z < wreck.z - 6 && before.has(id)) passed.add(id);
        if (Math.abs(z - wreck.z) < 2) closest = Math.min(closest, Math.abs(x - wreck.x));
      }
    });
    expect(passed.size).toBeGreaterThan(3);
    expect(closest).toBeGreaterThan(HALF_WIDTH_M * 2);
  });

  test("that is pushed clear of the road opens it again", () => {
    const scene = new Scene(street);
    const wreck = scene.crash();
    scene.run(20);
    const waiting = scene.behind(wreck)[0];
    expect(waiting.speed).toBe(0);
    wreck.x += 9;
    wreck.wreck(1);
    scene.run(12);
    expect(waiting.z).toBeLessThan(wreck.z - 10);
  });
});

test("a car that's hit is thrown aside, whatever it was about to do", () => {
  const scene = new Scene(street);
  for (let phase = 0; phase < 8; phase++) {
    scene.run(STEP);
    const car = scene.northbound.find(({ speed }) => speed > 3)!;
    Object.assign(car, { vx: 15, vz: 0 });
    car.wreck(15);
    scene.run(STEP);
    expect(car.vx).toBeGreaterThan(10);
  }
});

test("cars stay out of a junction with a wreck in it", () => {
  const scene = new Scene(street);
  const wreck = scene.crash();
  Object.assign(wreck, { x: 0, z: 0, heading: Math.PI / 4 });
  wreck.wreck(1);
  scene.run(10);
  const inside = () => scene.traffic.cars.filter((car) => !car.isWrecked && Math.hypot(car.x, car.z) < 5);
  scene.run(30, NEARBY, () => expect(inside()).toEqual([]));
});

test("only so many wrecks are kept, and the first to go are the oldest out of sight", () => {
  const scene = new Scene(avenue);
  const wrecks: TrafficDriver[] = [];
  const seen = { ...NEARBY, z: 460 };
  while (wrecks.length < settings.wreckage.most + 5) {
    const next = scene.traffic.cars.find(({ isWrecked }) => !isWrecked);
    if (next) {
      next.wreck(5);
      Object.assign(next, { x: 20 + (wrecks.length % 10) * 4, z: 400 - Math.floor(wrecks.length / 10) * 6, vx: 0, vz: 0 });
      wrecks.push(next);
    }
    scene.run(0.2, seen);
  }
  expect(scene.traffic.wrecks).toHaveLength(wrecks.length);
  scene.run(1, { ...seen, heading: Math.PI });
  expect(scene.traffic.wrecks).toHaveLength(settings.wreckage.most);
  expect(wrecks.slice(0, 5).some((wreck) => scene.traffic.cars.includes(wreck))).toBe(false);
});

test("a wreck on a bridge doesn't block the street under it", () => {
  const deck = { highway: "tertiary", lanes: "2", bridge: "yes", layer: "1" };
  const city = flatCity(
    [
      way(1, { highway: "tertiary", lanes: "2" }, [{ x: 0, z: 490, node: 1 }, { x: 0, z: -490, node: 2 }]),
      way(2, { highway: "tertiary", lanes: "2" }, [{ x: -300, z: 0, node: 3 }, { x: -60, z: 0, node: 4 }]),
      way(3, deck, [{ x: -60, z: 0, node: 4 }, { x: 60, z: 0, node: 5 }]),
      way(4, { highway: "tertiary", lanes: "2" }, [{ x: 60, z: 0, node: 5 }, { x: 300, z: 0, node: 6 }]),
    ],
    [],
  );
  const scene = new Scene(city);
  const car = scene.traffic.cars.find(({ leg }) => leg.lane.edge.isBridge) ?? scene.northbound[0];
  const height = city.ground.decks.find(({ edge }) => edge.isBridge)!;
  expect(height).toBeDefined();
  car.wreck(5);
  Object.assign(car, { x: 0, z: 1.7, y: city.ground.heightAt(0, 1.7, 200), vx: 0, vz: 0 });
  scene.run(1);
  const blocked = scene.northbound.flatMap(({ leg }) => leg.lane.roadblocks).filter(({ wreck }: Roadblock) => wreck === car);
  expect(car.y).toBeGreaterThan(city.ground.terrain.at(0, 1.7) + 3);
  expect(blocked).toEqual([]);
});
