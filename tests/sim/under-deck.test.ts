import { describe, expect, test } from "bun:test";
import physics from "../../config/physics.json";
import { findCar, tuneCar } from "../../src/sim/cars";
import { collideWithWalls } from "../../src/sim/collision";
import { NO_INPUT, Vehicle } from "../../src/sim/vehicle";
import { flatCity, way } from "../flat-world";

const [south, north] = [{ x: 0, z: -120, node: 4 }, { x: 0, z: 120, node: 5 }];
const HIGHWAY = { highway: "motorway" };
const city = flatCity(
  [
    way(1, { highway: "residential" }, [{ x: -200, z: 0, node: 1 }, { x: 200, z: 0, node: 2 }]),
    way(2, HIGHWAY, [{ x: 0, z: -450, node: 3 }, south]),
    way(3, { ...HIGHWAY, bridge: "yes", layer: "1" }, [south, north]),
    way(4, HIGHWAY, [north, { x: 0, z: 450, node: 6 }]),
  ],
  [],
);
const { ground, walls } = city;
const deckY = ground.heightAt(0, 0, Infinity);
const EAST = Math.PI / 2;
const { stepSeconds: dt } = physics;

describe("a car that flies towards a bridge over its street", () => {
  for (const speed of [20, 45, 80, 111]) {
    for (const height of [2, 4, 6]) {
      test(`passes below it at ${speed} m/s from ${height} m up`, () => {
        const { highest, hits, state } = fly({ x: -speed * 0.8 - 14, y: height, speed, climb: 4 });
        expect(hits).toBe(0);
        expect(highest).toBeLessThan(deckY - 2);
        expect(state.y).toBeLessThan(deckY);
      });
    }
  }
});

test("a car high above the bridge flies over it", () => {
  const { highest, hits } = fly({ x: -60, y: deckY + 12, speed: 90, climb: 6 });
  expect(hits).toBe(0);
  expect(highest).toBeGreaterThan(deckY + 1);
});

test("a car that takes off from the bridge lands on the bridge", () => {
  const car = carAt(0, -60, Math.PI, Infinity);
  Object.assign(car.state, { vz: 30, vy: 5, isGrounded: false });
  for (let time = 0; time < 1; time += dt) car.step(NO_INPUT, { ground, isOnRoad: true }, dt);
  expect(car.state.isGrounded).toBe(true);
  expect(car.state.y).toBeGreaterThan(5);
});

function fly({ x, y, speed, climb }: { x: number; y: number; speed: number; climb: number }) {
  const car = carAt(x, 0, EAST, 0);
  const { state } = car;
  Object.assign(state, { y, vx: speed, vy: climb, isGrounded: false });
  let highest = 0;
  let hits = 0;
  while (state.x < 30 && state.vx > 1) {
    const parts = Math.ceil((speed * dt) / physics.collision.maxTravelM);
    for (let i = 0; i < parts; i++) {
      car.step(NO_INPUT, { ground, isOnRoad: true }, dt / parts);
      if (collideWithWalls(state, walls)) hits++;
    }
    if (Math.abs(state.x) < 5) highest = Math.max(highest, state.y);
  }
  return { highest, hits, state };
}

function carAt(x: number, z: number, heading: number, y: number): Vehicle {
  return new Vehicle(tuneCar(findCar("comet"), "extreme"), { x, z, heading, y }, ground);
}
