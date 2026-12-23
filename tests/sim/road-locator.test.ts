import { expect, test } from "bun:test";
import { RoadLocator } from "../../src/sim/road-locator";
import { flatCity, way } from "../flat-world";

const city = flatCity(
  [
    way(1, { highway: "residential", name: "Low Street" }, [{ x: -200, z: 0, node: 1 }, { x: 200, z: 0, node: 2 }]),
    way(2, { highway: "primary", name: "High Bridge", bridge: "yes" }, [{ x: 0, z: -120, node: 3 }, { x: 0, z: 120, node: 4 }]),
  ],
  [],
);
const locator = new RoadLocator(city);
const namesAt = (x: number, y: number, z: number) => locator.spotsUnder({ x, y, z }, () => true).map(({ edge }) => edge.name);

test("tells a bridge from the street below it", () => {
  expect(namesAt(0, 0, 0)).toEqual(["Low Street"]);
  expect(namesAt(0, city.ground.heightAt(0, 0, Infinity), 0)).toEqual(["High Bridge"]);
});

test("looks further for a street on the car's own level", () => {
  expect(namesAt(0, 0, 30)).toEqual(["Low Street"]);
});
