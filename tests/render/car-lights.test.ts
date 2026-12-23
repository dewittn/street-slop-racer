import { describe, expect, test } from "bun:test";
import bodies from "../../config/car-bodies.json";
import { bodySpecFor } from "../../src/render/race/car-shape/body-spec";
import { buildCarModel } from "../../src/render/race/car-shape/car-geometry";
import { findLampPlaces } from "../../src/render/race/cars/car-lights";

describe("car lights", () => {
  test.each(Object.keys(bodies.bodies))("the %s has headlights at the front and tail lights at the back", (id) => {
    const { head, tail } = findLampPlaces(buildCarModel(bodySpecFor(id), bodies.sliceM.traffic).body);
    for (const { x, y } of [head, tail]) {
      expect(x).toBeGreaterThan(0.3);
      expect(y).toBeGreaterThan(0.3);
      expect(y).toBeLessThan(2);
    }
    expect(head.z).toBeLessThan(-1);
    expect(tail.z).toBeGreaterThan(1);
  });
});
