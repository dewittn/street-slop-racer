import { describe, expect, test } from "bun:test";
import duels from "../../config/duels.json";
import { findCar } from "../../src/sim/cars";
import { shelterBehind, Slipstream } from "../../src/sim/slipstream";
import { NO_INPUT, Vehicle } from "../../src/sim/vehicle";
import { flatGround } from "../flat-world";

const { buildSeconds, graceSeconds, slingSeconds, slingPull, minSpeed, halfWidthM } = duels.slipstream;
const FRAME = 1 / 60;
const goingNorth = (x: number, z: number, speed: number) => ({ x, y: 0, z, heading: 0, vx: 0, vz: -speed });

function draftFor(stream: Slipstream, seconds: number, leader = goingNorth(0, -10, 40)): (number | undefined)[] {
  return Array.from({ length: Math.round(seconds / FRAME) }, () => stream.update(goingNorth(0, 0, 40), [leader], FRAME));
}

describe("shelter behind another car", () => {
  const behind = (x: number, z: number, speed = 40) => shelterBehind(goingNorth(0, 0, 40), [goingNorth(x, z, speed)]);

  test("is strongest close behind and gone when far away, beside or in front", () => {
    expect(behind(0, -6)).toBeGreaterThan(behind(0, -20));
    expect(behind(0, -20)).toBeGreaterThan(0);
    expect(behind(0, -60)).toBe(0);
    expect(behind(halfWidthM + 0.5, -8)).toBe(0);
    expect(behind(0, 8)).toBe(0);
  });

  test("needs speed, and a car that is not much slower", () => {
    expect(behind(0, -8, 10)).toBe(0);
    expect(behind(0, -8, -40)).toBe(0);
    expect(shelterBehind(goingNorth(0, 0, minSpeed - 1), [goingNorth(0, -8, 40)])).toBe(0);
  });
});

describe("building up a draft", () => {
  test("fills while tucked in and slings the car when it pulls out", () => {
    const stream = new Slipstream();
    draftFor(stream, buildSeconds * 2);
    expect(stream.pull).toBe(1);
    const [drafted] = draftFor(stream, FRAME, goingNorth(3, -8, 40));
    expect(drafted).toBeGreaterThan(buildSeconds);
    expect(stream.pull).toBe(slingPull);
    draftFor(stream, slingSeconds + 0.1, goingNorth(3, -8, 40));
    expect(stream.pull).toBe(0);
  });

  test("a leader that turns off or gets away ends the draft without a slingshot", () => {
    for (const leader of [{ ...goingNorth(3, -8, 0), vx: 40 }, goingNorth(0, -80, 60)]) {
      const stream = new Slipstream();
      draftFor(stream, buildSeconds * 2);
      expect(draftFor(stream, graceSeconds + 0.1, leader).every((sling) => sling === undefined)).toBe(true);
      expect(stream.pull).toBe(0);
    }
  });

  test("a short tuck gives no slingshot, and a wreck clears it", () => {
    const stream = new Slipstream();
    draftFor(stream, buildSeconds * 0.4);
    expect(draftFor(stream, 0.5, goingNorth(5, -8, 40)).every((sling) => sling === undefined)).toBe(true);
    draftFor(stream, buildSeconds * 2);
    stream.clear();
    expect(stream.pull).toBe(0);
  });
});

test("a full draft makes the same car faster, but less than boost does", () => {
  const speedWith = (slipstream: number, isBoosting = false) => {
    const ground = flatGround();
    const car = new Vehicle(findCar("comet"), { x: 0, z: 900, heading: 0 }, ground);
    for (let t = 0; t < 14; t += FRAME) {
      Object.assign(car.state, { slipstream, boostCharge: 1, z: 0 });
      car.step({ ...NO_INPUT, throttle: 1, boost: isBoosting }, { ground, isOnRoad: true }, FRAME);
    }
    return car.speed;
  };
  const [open, drafting, boosting] = [speedWith(0), speedWith(1), speedWith(0, true)];
  expect(drafting).toBeGreaterThan(open * 1.08);
  expect(boosting).toBeGreaterThan(drafting);
});
