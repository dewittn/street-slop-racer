import { beforeEach, describe, expect, test } from "bun:test";
import type { Gate } from "../../src/course/types";
import { CourseWatch, type Sighting } from "../../src/sim/course-watch";
import type { VehicleState } from "../../src/sim/types";

const gate = { x: 0, z: 0, dirX: 1, dirZ: 0, halfWidth: 6, kind: "checkpoint" } as Gate;
const car = (x: number, z: number, vx: number) => ({ x, z, vx, vz: 0 }) as VehicleState;
let watch: CourseWatch;

function see(sighting: Omit<Sighting, "gate">, seconds: number): string | undefined {
  for (let t = 0; t < seconds; t += 0.1) watch.update({ ...sighting, gate }, 0.1);
  return watch.alert;
}

beforeEach(() => {
  watch = new CourseWatch();
});

describe("CourseWatch", () => {
  test("stays quiet on the way to a checkpoint", () => {
    expect(see({ car: car(-60, 0, 30), isNearRoute: true, metresPastGate: -60 }, 2)).toBeUndefined();
  });

  test("reports a checkpoint driven past, and keeps reporting it off the route", () => {
    expect(see({ car: car(30, 14, 30), isNearRoute: true, metresPastGate: 30 }, 1)).toBe("missed-gate");
    expect(see({ car: car(200, 300, 30), isNearRoute: false, metresPastGate: 30 }, 1)).toBe("missed-gate");
    expect(see({ car: car(40, 0, -10), isNearRoute: true, metresPastGate: 40 }, 1)).toBe("missed-gate");
    expect(see({ car: car(-5, 0, -10), isNearRoute: true, metresPastGate: -5 }, 0.1)).toBeUndefined();
  });

  test("reports a checkpoint passed on a parallel street", () => {
    expect(see({ car: car(-40, 90, 30), isNearRoute: false, metresPastGate: -40 }, 2)).toBe("off-course");
    expect(see({ car: car(30, 90, 30), isNearRoute: false, metresPastGate: -40 }, 1)).toBe("missed-gate");
  });

  test("ignores a checkpoint for the way back out of a dead end", () => {
    expect(see({ car: car(40, 0, -20), isNearRoute: true, metresPastGate: 40 }, 2)).toBeUndefined();
  });

  test("forgives a moment off the road", () => {
    expect(see({ car: car(-60, 30, 30), isNearRoute: false, metresPastGate: -60 }, 0.4)).toBeUndefined();
  });
});
