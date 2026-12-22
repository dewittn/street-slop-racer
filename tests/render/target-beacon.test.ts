import { describe, expect, test } from "bun:test";
import type { Route } from "../../src/course/types";
import { isBeaconLit } from "../../src/render/race/course/target-beacon";
import type { Racer } from "../../src/sim/types";

const course = { isOpen: false } as Route;
const openCourse = { isOpen: true } as Route;

function racer(values: Partial<Racer> = {}): Racer {
  return { nextGate: 1, ...values } as Racer;
}

describe("the beam over the next gate", () => {
  test("on a set course it lights only after a gate was missed", () => {
    expect(isBeaconLit(course, racer())).toBe(false);
    expect(isBeaconLit(course, racer({ courseAlert: "off-course" }))).toBe(false);
    expect(isBeaconLit(course, racer({ courseAlert: "missed-gate" }))).toBe(true);
  });

  test("in open races it is always lit", () => {
    expect(isBeaconLit(openCourse, racer())).toBe(true);
  });

  test("it goes out at the finish", () => {
    expect(isBeaconLit(course, racer({ courseAlert: "missed-gate", finishTime: 61 }))).toBe(false);
    expect(isBeaconLit(openCourse, racer({ finishTime: 61 }))).toBe(false);
  });
});
