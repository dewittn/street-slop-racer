import { expect, test } from "bun:test";
import { look } from "../../src/render/world/look";
import { regionOf } from "../../src/render/world/region";

const areaAt = (lat: number, lon: number) => ({ lat, lon, size: 1000 });

test("each place gets the look of its region", () => {
  const { northernStates, mediterranean, westCoast, britain, elsewhere } = look.regions;
  expect(regionOf(areaAt(40.7025, -73.9895))).toEqual(northernStates);
  expect(regionOf(areaAt(43.7375, 7.4245))).toEqual(mediterranean);
  expect(regionOf(areaAt(37.8022, -122.4175))).toEqual(westCoast);
  expect(regionOf(areaAt(51.5136, -0.1365))).toEqual(britain);
  expect(regionOf(areaAt(-23.5617, -46.656))).toEqual(elsewhere);
});

test("no place on earth is without a region", () => {
  for (const lat of [-90, -54.8, 0, 69.6, 90]) {
    for (const lon of [-180, -74, 7.4, 139.7, 180]) expect(regionOf(areaAt(lat, lon))).toBeDefined();
  }
});

test("the tree shares of a region add up to one", () => {
  for (const { trees } of Object.values(look.regions)) {
    expect(Object.values(trees).reduce((sum, share) => sum + share, 0)).toBeCloseTo(1, 5);
  }
});
