import { describe, expect, test } from "bun:test";
import bodies from "../../config/car-bodies.json";
import { bodySpecFor } from "../../src/render/race/car-shape/body-spec";
import { buildCarModel } from "../../src/render/race/car-shape/car-geometry";
import { beaconAt } from "../../src/render/race/cars/beacon";
import { findLampPlaces } from "../../src/render/race/cars/car-lights";
import { glyphNumbers } from "../../src/render/race/cars/plate-glyphs";

describe("the police car", () => {
  test("has its light bar on the roof, and other cars have none", () => {
    const placesOf = (id: string) => findLampPlaces(buildCarModel(bodySpecFor(id), bodies.sliceM.traffic).body);
    expect(placesOf("patrol").beacon?.y).toBeGreaterThan(1.45);
    expect(placesOf("sedan").beacon).toBeUndefined();
  });

  test("the white panels lie under the door seams, not over them", () => {
    const { decals } = bodySpecFor("patrol");
    const surfaces = decals.map(({ surface }) => surface);
    expect(surfaces.lastIndexOf("livery")).toBeLessThan(surfaces.indexOf("seam"));
    expect(surfaces.indexOf("doorBadge")).toBeGreaterThan(surfaces.lastIndexOf("seam"));
  });

  test("red and blue take turns while the siren is on, and stay dark when it's off", () => {
    const moments = Array.from({ length: 400 }, (_, i) => beaconAt(i / 100, true));
    expect(moments.some(({ red }) => red > 0)).toBe(true);
    expect(moments.some(({ blue }) => blue > 0)).toBe(true);
    expect(moments.some(({ red, blue }) => red > 0 && blue > 0)).toBe(false);
    expect(beaconAt(0, false)).toEqual({ red: 0, blue: 0 });
  });

  test("the lettering only uses letters the cars can carry", () => {
    expect(glyphNumbers(bodies.badge)).toHaveLength(bodies.badge.length);
    expect(() => glyphNumbers("né")).toThrow();
  });
});
