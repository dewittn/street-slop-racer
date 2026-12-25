import { describe, expect, test } from "bun:test";
import bodies from "../../config/car-bodies.json";
import look from "../../config/race-look.json";
import { bodySpecFor } from "../../src/render/race/car-shape/body-spec";
import { CarRig, type CarSample } from "../../src/render/race/cars/car-rig";

const FRAME = 1 / 60;
const FULL_TURN = Math.PI * 2;
const still: CarSample = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, speed: 0, vy: 0, steer: 0, isBraking: false, size: 1, isGrounded: true, isTumbling: false };

function newRig(): CarRig {
  const rig = new CarRig(bodySpecFor("sedan"), "#c02020", 3);
  rig.update(still, FRAME);
  return rig;
}

test("very sensitive steering never turns the front wheels past their stop", () => {
  const rig = newRig();
  for (let i = 0; i < 120; i++) rig.update({ ...still, steer: 1.6 }, FRAME);
  expect(rig.steer).toBeCloseTo(look.cars.maxSteer, 3);
  for (let i = 0; i < 240; i++) rig.update({ ...still, steer: -1.6 }, FRAME);
  expect(rig.steer).toBeCloseTo(-look.cars.maxSteer, 3);
});

describe("the wheels of a moving car", () => {
  const cars = Object.keys(bodies.bodies);

  test.each(cars)("%s: never turn so far in a frame that they seem to stand still or roll back", (id) => {
    const spec = bodySpecFor(id);
    const spacing = FULL_TURN / bodies.wheels[spec.wheel.style].spokes;
    for (const speed of [3, 12, 13, 25, 60, 110]) {
      const rig = new CarRig(spec, "#c02020", 3);
      rig.update({ ...still, speed }, FRAME);
      expect(rig.spin / spacing).toBeGreaterThan(0.05);
      expect(rig.spin / spacing).toBeLessThan(0.4);
      rig.update({ ...still, speed: -speed }, FRAME);
      expect(rig.spin).toBeCloseTo(0);
    }
  });

  test("turn as fast as the road passes at walking pace", () => {
    const rig = newRig();
    rig.update({ ...still, speed: 2 }, FRAME);
    expect(rig.spin).toBeCloseTo((2 * FRAME) / rig.spec.wheel.radius);
  });
});

describe("a tumbling car", () => {
  test("follows a roll of several turns without lag", () => {
    const rig = newRig();
    for (let roll = 0; roll < 3 * FULL_TURN; roll += 0.2) {
      rig.update({ ...still, roll, isTumbling: true }, FRAME);
      expect(rig.motion.roll).toBe(roll);
      expect(rig.chassis.elements[5]).toBeCloseTo(Math.cos(roll), 5);
    }
  });

  test("puts a hit on the side it came from, whichever way the car points", () => {
    const rig = newRig();
    rig.update({ ...still, heading: Math.PI / 2 }, FRAME);
    const behind = rig.toBody({ x: -2, z: 0 });
    expect(behind.x).toBeCloseTo(0, 5);
    expect(behind.z).toBeCloseTo(2, 5);
  });
});
