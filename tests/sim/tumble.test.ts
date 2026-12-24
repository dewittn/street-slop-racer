import { describe, expect, test } from "bun:test";
import { SpatialGrid } from "../../src/geo/spatial-grid";
import { liftAt, Tumble } from "../../src/sim/tumble";
import type { City, Wall } from "../../src/world/city";
import { flatGround } from "../flat-world";

const DT = 1 / 120;
const SHAPE = { halfWidthM: 0.9, heightM: 1.4 };
const city = { ground: flatGround(), walls: new SpatialGrid<Wall>(12) } as City;

function hit(vx: number, vz: number) {
  const car = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, vx, vz, yawRate: 0 };
  const tumble = new Tumble(car, SHAPE);
  tumble.strike(Math.hypot(vx, vz));
  let highest = 0;
  let deepest = 0;
  for (let i = 0; i < 12 / DT; i++) {
    tumble.step(DT, city);
    highest = Math.max(highest, car.y);
    deepest = Math.min(deepest, car.y - liftAt(car.roll, SHAPE));
  }
  return { car, highest, deepest };
}

describe("a struck car", () => {
  test("slides and stays on its wheels after a shove", () => {
    const { car, highest } = hit(0, -7);
    expect(car.z).toBeLessThan(-2);
    expect(highest).toBeLessThan(0.1);
    expect(car.roll).toBe(0);
  });

  test("is thrown clear by a hard hit and rolls the way it was pushed", () => {
    const right = hit(35, 0);
    const left = hit(-35, 0);
    expect(right.car.x).toBeGreaterThan(40);
    expect(right.highest).toBeGreaterThan(1.5);
    expect(right.car.roll).toBeGreaterThan(Math.PI / 2 - 0.05);
    expect(left.car.roll).toBeCloseTo(-right.car.roll, 5);
  });

  test("comes to rest on its wheels, side or roof, and never below the ground", () => {
    for (const speed of [12, 20, 35, 60, 90]) {
      const { car, deepest } = hit(speed * 0.8, -speed * 0.6);
      expect(Math.hypot(car.vx, car.vz)).toBe(0);
      expect(Math.abs(Math.sin(car.roll * 2))).toBeLessThan(0.01);
      expect(car.y).toBeCloseTo(liftAt(car.roll, SHAPE), 2);
      expect(deepest).toBeGreaterThan(-0.35);
    }
  });
});

test.each([0.08, 0.2, 0.3])("a car knocked down a hill of %p still comes to rest", (slope) => {
  const hill = { ground: flatGround((_, z) => z * slope), walls: new SpatialGrid<Wall>(12) } as City;
  const slide = (speed: number) => {
    const car = { x: 0, y: hill.ground.heightAt(0, 100, 0), z: 100, heading: 0, pitch: -Math.atan(slope), roll: 0, vx: 0, vz: -speed, yawRate: 0 };
    const tumble = new Tumble(car, SHAPE);
    tumble.strike(7);
    for (let i = 0; i < 8 / DT; i++) tumble.step(DT, hill);
    expect(Math.hypot(car.vx, car.vz)).toBe(0);
    expect(car.y).toBeCloseTo(hill.ground.heightAt(car.x, car.z, car.y), 1);
    return 100 - car.z;
  };
  expect(slide(20)).toBeGreaterThan(10);
  expect(slide(20)).toBeLessThan(45);
});

test("one long contact counts as one hit, unless it gets harder", () => {
  const tumble = new Tumble({ x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, vx: 0, vz: -10, yawRate: 0 }, SHAPE);
  const strikeAfter = (seconds: number, speed: number) => {
    for (let i = 0; i < seconds / DT; i++) tumble.step(DT, city);
    return tumble.strike(speed);
  };
  expect(tumble.strike(8)).toBe(true);
  expect(strikeAfter(0.2, 6)).toBe(false);
  expect(strikeAfter(0.2, 6)).toBe(false);
  expect(strikeAfter(0.1, 20)).toBe(true);
  expect(strikeAfter(0.5, 6)).toBe(true);
});

test("a wreck that lies still can be pushed again", () => {
  const car = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, vx: 0, vz: -10, yawRate: 0 };
  const tumble = new Tumble(car, SHAPE);
  tumble.strike(8);
  for (let i = 0; i < 6 / DT; i++) tumble.step(DT, city);
  const { z } = car;
  tumble.step(DT, city);
  expect(car.z).toBe(z);
  car.vz = -6;
  tumble.strike(6);
  for (let i = 0; i < 2 / DT; i++) tumble.step(DT, city);
  expect(car.z).toBeLessThan(z - 1);
});

test("the lift keeps a rolled body on the ground", () => {
  expect(liftAt(0, SHAPE)).toBe(0);
  expect(liftAt(Math.PI / 2, SHAPE)).toBeCloseTo(0.9, 5);
  expect(liftAt(Math.PI, SHAPE)).toBeCloseTo(1.4, 5);
});
