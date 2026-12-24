import { describe, expect, test } from "bun:test";
import physics from "../../config/physics.json";
import { cars, findCar, tuneCar } from "../../src/sim/cars";
import type { DriveInput } from "../../src/sim/types";
import { NO_INPUT, Vehicle } from "../../src/sim/vehicle";
import { Polyline } from "../../src/geo/polyline";
import { Ground } from "../../src/world/ground";
import { flatCity, flatGround, flatTerrain, way } from "../flat-world";

const DT = 1 / 120;
const EAST = Math.PI / 2;
const flat = flatGround();

function drive(vehicle: Vehicle, seconds: number, input: Partial<DriveInput>, ground = flat, isOnRoad = true): void {
  for (let i = 0; i < seconds / DT; i++) vehicle.step({ ...NO_INPUT, ...input }, { ground, isOnRoad }, DT);
}

const newCar = (id = "comet", ground = flat, x = -900) => new Vehicle(findCar(id), { x, z: 0, heading: EAST }, ground);

describe("recalling an earlier moment", () => {
  test("drives on exactly as it did the first time", () => {
    const first = newCar();
    drive(first, 2, { throttle: 1 });
    drive(first, 0.4, { throttle: 1, steer: 0.8, eBrake: true });
    const [state, memory] = [{ ...first.state }, first.memory];
    const second = newCar("comet", flat, 300);
    second.recall(state, memory);
    for (const car of [first, second]) drive(car, 1, { throttle: 1, steer: 0.5 });
    expect(second.state).toEqual(first.state);
    expect(second.memory).toEqual(first.memory);
  });
});

describe("Vehicle", () => {
  test("accelerates along its heading and brakes to a stop", () => {
    const car = newCar();
    drive(car, 3, { throttle: 1 });
    expect(car.state.x).toBeGreaterThan(-860);
    expect(car.state.z).toBeCloseTo(0, 6);
    drive(car, 1.4, { brake: 1 });
    expect(car.speed).toBeLessThan(5);
  });

  test("reverses when braking from a standstill", () => {
    const car = newCar();
    drive(car, 1, { brake: 1 });
    expect(car.state.forwardSpeed).toBeLessThan(-3);
  });

  test("is slower off the road", () => {
    const onRoad = newCar();
    const offRoad = newCar();
    drive(onRoad, 4, { throttle: 1 });
    drive(offRoad, 4, { throttle: 1 }, flat, false);
    expect(offRoad.speed).toBeLessThan(onRoad.speed * 0.8);
  });

  test("refuses an unknown car", () => expect(() => findCar("tank")).toThrow("tank"));
});

describe("straightening up", () => {
  const { mostAngle, steerFade } = physics.straighten;

  function headingAfter(angle: number, seconds: number, input: Partial<DriveInput>, roadHeading?: number): number {
    const car = newCar();
    drive(car, 2, { throttle: 1 });
    Object.assign(car.state, { heading: EAST + angle, vx: Math.cos(angle) * car.speed, vz: Math.sin(angle) * car.speed });
    for (let i = 0; i < seconds / DT; i++) car.step({ ...NO_INPUT, throttle: 0.5, ...input }, { ground: flat, isOnRoad: true, roadHeading }, DT);
    return car.state.heading - EAST;
  }

  test("the car comes back in line with the street once you let go of the wheel", () => {
    for (const angle of [0.15, -0.15]) {
      expect(headingAfter(angle, 1.5, {}, EAST)).toBeCloseTo(0, 1);
      expect(headingAfter(angle, 1.5, {})).toBeCloseTo(angle, 2);
    }
  });

  test("it works across north, where the heading wraps around", () => {
    expect(headingAfter(0.15, 1.5, {}, EAST - Math.PI * 2)).toBeCloseTo(0, 1);
  });

  test("steering takes over from it", () => {
    expect(headingAfter(0, 0.5, { steer: steerFade }, EAST)).toBeCloseTo(headingAfter(0, 0.5, { steer: steerFade }), 1);
    expect(headingAfter(0, 0.5, { steer: 1 }, EAST)).toBeGreaterThan(0.2);
  });

  test("a car that points well away from the street, as in a turn, is left alone", () => {
    expect(headingAfter(mostAngle + 0.05, 1, {}, EAST)).toBeCloseTo(mostAngle + 0.05, 2);
  });

  test("reversing isn't affected", () => {
    const reverse = (roadHeading?: number) => {
      const car = newCar();
      for (let i = 0; i < 2 / DT; i++) car.step({ ...NO_INPUT, brake: 1 }, { ground: flat, isOnRoad: true, roadHeading }, DT);
      return car.state.heading;
    };
    expect(reverse(EAST + 0.2)).toBe(reverse());
  });
});

describe("drifting", () => {
  test.each(cars.map((car) => car.id))("%s kicks its tail out on the e-brake and catches it with countersteer", (id) => {
    const car = newCar(id);
    drive(car, 2, { throttle: 1 });
    drive(car, 0.45, { throttle: 1, steer: 1, eBrake: true });
    expect(car.state.isDrifting).toBe(true);
    drive(car, 0.4, { throttle: 1, steer: 1 });
    expect(Math.abs(car.state.slipAngle)).toBeGreaterThan(0.25);
    drive(car, 1.2, { throttle: 1, steer: -0.4 });
    expect(car.state.isDrifting).toBe(false);
    expect(car.speed).toBeGreaterThan(14);
  });

  test.each(cars.map((car) => car.id))("%s slides a little on a tap and more on a hold, without spinning", (id) => {
    const slide = (eBrakeSeconds: number) => {
      const car = newCar(id);
      drive(car, 2, { throttle: 1 });
      let deepest = 0;
      let fastestSpin = 0;
      for (let t = 0; t < 0.9; t += DT) {
        drive(car, DT, { throttle: 1, steer: 1, eBrake: t < eBrakeSeconds });
        deepest = Math.max(deepest, Math.abs(car.state.slipAngle));
        fastestSpin = Math.max(fastestSpin, Math.abs(car.state.yawRate));
      }
      return { deepest, fastestSpin };
    };
    const tap = slide(0.12);
    const hold = slide(0.9);
    expect(tap.deepest).toBeGreaterThan(0.15);
    expect(tap.deepest).toBeLessThan(hold.deepest * 0.8);
    expect(hold.fastestSpin).toBeLessThan(2.8);
  });

  describe("held after the e-brake is let go", () => {
    const sliding = (id = "comet") => {
      const car = newCar(id, flat, 0);
      drive(car, 2, { throttle: 1 });
      drive(car, 0.35, { throttle: 1, steer: 1, eBrake: true });
      return car;
    };

    function secondsToEnd(car: Vehicle, input: Partial<DriveInput>): number {
      let seconds = 0;
      for (; car.state.isDrifting && seconds < 5; seconds += DT) drive(car, DT, input);
      return seconds;
    }

    test.each(cars.map((car) => car.id))("%s slides on for as long as you steer into it on the gas", (id) => {
      for (const steer of [1, 0.5, 0.2]) {
        const car = sliding(id);
        expect(secondsToEnd(car, { throttle: 1, steer })).toBeGreaterThan(4.9);
        drive(car, 20, { throttle: 1, steer });
        expect(car.state.isDrifting).toBe(true);
        expect(car.state.slipAngle).toBeLessThan(-0.08);
      }
    });

    test("steering in tightens it and easing off widens it", () => {
      const turnAt = (steer: number) => {
        const car = sliding();
        drive(car, 2, { throttle: 1, steer });
        return car.state.yawRate;
      };
      expect(turnAt(1)).toBeGreaterThan(turnAt(0.5) * 1.3);
      expect(turnAt(0.5)).toBeGreaterThan(turnAt(0.2) * 1.3);
    });

    test("fades without gas", () => {
      expect(secondsToEnd(sliding(), { steer: 1 })).toBeLessThan(4);
    });

    test.each(cars.map((car) => car.id))("%s drives straight again soon after you centre the wheel", (id) => {
      const car = sliding(id);
      drive(car, 6, { throttle: 1, steer: 0.8 });
      const seconds = secondsToEnd(car, { throttle: 1 });
      expect(seconds).toBeGreaterThan(physics.drift.exitSeconds);
      expect(seconds).toBeLessThan(0.8);
    });

    test("swings from side to side as one drift, even with a short pause between", () => {
      const car = sliding();
      const isSliding: boolean[] = [];
      for (const side of [-1, 1, -1, 1]) {
        for (const [seconds, steer] of [[0.2, 0], [1, side * 0.8]]) {
          drive(car, seconds, { throttle: 1, steer });
          isSliding.push(car.state.isDrifting);
        }
        expect(car.state.slipAngle * side).toBeLessThan(-0.2);
      }
      expect(isSliding).not.toContain(false);
    });

    test("ends when it gets too slow", () => {
      const car = sliding();
      expect(secondsToEnd(car, { brake: 1, steer: 1 })).toBeLessThan(2);
    });
  });

  test("steering alone keeps grip", () => {
    const car = newCar();
    drive(car, 2, { throttle: 1 });
    drive(car, 1, { throttle: 1, steer: 1 });
    expect(car.state.isDrifting).toBe(false);
    expect(Math.abs(car.state.slipAngle)).toBeLessThan(0.15);
  });

  test("needs some speed", () => {
    const car = newCar();
    drive(car, 0.3, { throttle: 1 });
    drive(car, 0.2, { steer: 1, eBrake: true });
    expect(car.state.isDrifting).toBe(false);
  });
});

test("boost adds speed until the charge runs out", () => {
  const car = newCar();
  const plain = newCar();
  drive(car, 1, { throttle: 1, boost: true });
  drive(plain, 1, { throttle: 1 });
  expect(car.speed).toBeGreaterThan(plain.speed * 1.3);
  drive(car, 3, { throttle: 1, boost: true });
  expect(car.state.isBoosting).toBe(false);
  expect(car.state.boostCharge).toBeLessThan(0.1);
});

test("a fast car leaves the ground over a sharp crest and settles after landing", () => {
  const crest = flatGround((x) => (x < -700 ? 0 : -Math.min(30, (x + 700) * 0.4)));
  const car = newCar("arrow", crest);
  let airTime = 0;
  for (let i = 0; i < 9 / DT; i++) {
    car.step({ ...NO_INPUT, throttle: 1 }, { ground: crest, isOnRoad: true }, DT);
    airTime = Math.max(airTime, car.state.airTime);
  }
  expect(airTime).toBeGreaterThan(0.4);
  expect(car.state.isGrounded).toBe(true);
  expect(car.state.y).toBeCloseTo(crest.heightAt(car.state.x, 0, Infinity), 3);
});

test("a car placed on a hill already sits on the slope", () => {
  const downhill = flatGround((x) => -x * 0.25);
  const { state } = newCar("comet", downhill, 0);
  expect(state.pitch).toBeCloseTo(-Math.atan(0.25), 2);
  const acrossHill = new Vehicle(findCar("comet"), { x: 0, z: 0, heading: 0 }, downhill);
  expect(acrossHill.state.pitch).toBeCloseTo(0, 2);
  expect(acrossHill.state.roll).toBeCloseTo(Math.atan(0.25), 2);
});

test("a car that climbs a sheer step is not thrown into the air", () => {
  const cliff = flatGround((x) => (x < -700 ? 0 : 12));
  const car = newCar("arrow", cliff);
  let highest = 0;
  for (let i = 0; i < 8 / DT; i++) {
    car.step({ ...NO_INPUT, throttle: 1 }, { ground: cliff, isOnRoad: true }, DT);
    highest = Math.max(highest, car.state.y);
  }
  expect(car.state.x).toBeGreaterThan(-690);
  expect(highest).toBeLessThan(13);
});

describe("a car that shouldn't take off", () => {
  test.each([25, 80, 115])("rolls over a kerb of 14 cm at %d m/s", (speed) => {
    const [road] = flatCity([way(1, { highway: "primary" }, [{ x: 0, z: 0, node: 1 }, { x: 400, z: 0, node: 2 }])], []).network.edges;
    const kerb = { edge: road, line: new Polyline(road.line.points), heights: [0.14, 0.14], step: 400, isSolid: [true, true] };
    const ground = new Ground(flatTerrain(), [kerb]);
    const car = newCar("arrow", ground, -100);
    Object.assign(car.state, { vx: speed, forwardSpeed: speed });
    while (car.state.x < 100) {
      for (let part = 0; part < 2; part++) car.step({ ...NO_INPUT, throttle: 1 }, { ground, isOnRoad: true }, DT / 2);
      expect(car.state.isGrounded).toBe(true);
    }
    expect(car.state.y).toBeCloseTo(0.14, 3);
  });

  test("stays on a hill when a crash takes most of its speed", () => {
    const hill = flatGround((x) => (x + 900) * 0.2);
    const car = newCar("arrow", hill);
    Object.assign(car.state, { vx: 70, forwardSpeed: 70 });
    drive(car, 0.5, { throttle: 1 }, hill);
    expect(car.state.vy).toBeGreaterThan(10);
    car.state.vx *= 0.25;
    drive(car, DT * 3, { throttle: 1 }, hill);
    expect(car.state.isGrounded).toBe(true);
  });
});

describe("in the air", () => {
  const cliff = flatGround((x) => (x < -700 ? 0 : -40));
  const jump = (steer: number) => {
    const car = newCar("comet", cliff);
    while (car.state.isGrounded) drive(car, DT, { throttle: 1 }, cliff);
    const { x, z } = car.state;
    drive(car, 0.8, { steer }, cliff);
    expect(car.state.isGrounded).toBe(false);
    return { ahead: car.state.x - x, sideways: car.state.z - z, slip: car.state.slipAngle };
  };

  test("steering bends the flight and not only the nose", () => {
    const straight = jump(0);
    const right = jump(1);
    expect(straight.sideways).toBeCloseTo(0, 3);
    expect(right.sideways).toBeGreaterThan(5);
    expect(jump(-1).sideways).toBeCloseTo(-right.sideways, 3);
    expect(Math.abs(right.slip)).toBeLessThan(0.15);
  });

  test("small bumps do not launch a car, even at the highest speed", () => {
    const bumpy = flatGround((x) => (Math.round(x / 5) % 2) * 0.12);
    const car = new Vehicle(tuneCar(findCar("comet"), "extreme"), { x: -900, z: 0, heading: EAST }, bumpy);
    let flew = 0;
    while (car.state.x < 800) {
      drive(car, DT, { throttle: 1 }, bumpy);
      if (!car.state.isGrounded) flew++;
    }
    expect(car.speed).toBeGreaterThan(95);
    expect(flew).toBe(0);
  });
});

test("each speed class has its own top speed", () => {
  const reach = (speed: "street" | "fast" | "extreme") => {
    const car = new Vehicle(tuneCar(findCar("comet"), speed), { x: 0, z: 0, heading: EAST }, flat);
    for (let i = 0; i < 25 / DT; i++) {
      car.step({ ...NO_INPUT, throttle: 1 }, { ground: flat, isOnRoad: true }, DT);
      car.state.x = 0;
    }
    return car.speed * 2.237;
  };
  expect(reach("street")).toBeWithin(115, 130);
  expect(reach("fast")).toBeWithin(170, 190);
  expect(reach("extreme")).toBeWithin(235, 255);
});

test("the steering gets sharper with speed, so fast cars still change lanes quickly", () => {
  const secondsToChangeLane = (mph: number) => {
    const car = new Vehicle(tuneCar(findCar("comet"), "extreme"), { x: -900, z: 0, heading: EAST }, flat);
    Object.assign(car.state, { vx: mph / 2.237, forwardSpeed: mph / 2.237 });
    let seconds = 0;
    for (; car.state.z < 3.5; seconds += DT) drive(car, DT, { throttle: 1, steer: 1 });
    return seconds;
  };
  expect(secondsToChangeLane(250)).toBeLessThan(secondsToChangeLane(60));
  expect(secondsToChangeLane(250)).toBeLessThan(0.45);
});

test("a shaken car keeps sliding sideways", () => {
  const slideAfterShove = (isShaken: boolean) => {
    const car = newCar();
    drive(car, 2, { throttle: 1 });
    if (isShaken) car.shake(12);
    car.state.vz += 8;
    drive(car, 0.5, { throttle: 1 });
    return car.state.z;
  };
  expect(slideAfterShove(true)).toBeGreaterThan(slideAfterShove(false) * 2);
});
