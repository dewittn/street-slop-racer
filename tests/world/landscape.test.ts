import { expect, test } from "bun:test";
import { buildLandscape } from "../../src/world/landscape";
import { AREA, way } from "../flat-world";

const ring = [{ x: 0, z: 0, node: 1 }, { x: 50, z: 0, node: 2 }, { x: 50, z: 50, node: 3 }, { x: 0, z: 0, node: 1 }];

test("sorts parks, water, trees and coast", () => {
  const landscape = buildLandscape(
    {
      elements: [
        way(1, { leisure: "park" }, ring),
        way(2, { natural: "water" }, ring),
        way(3, { natural: "coastline" }, ring),
        way(4, { landuse: "retail" }, ring),
        { type: "node", id: 5, lat: 40, lon: -100, tags: { natural: "tree" } },
      ],
    },
    AREA,
  );
  expect(landscape.surfaces.map((surface) => surface.kind)).toEqual(["grass", "water"]);
  expect(landscape.trees).toHaveLength(1);
  expect(landscape.hasCoastline).toBe(true);
});
