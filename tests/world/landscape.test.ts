import { expect, test } from "bun:test";
import { buildLandscape, surfaceTags } from "../../src/world/landscape";
import { AREA, square, way } from "../flat-world";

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
  expect(landscape.surfaces.map((surface) => surface.kind)).toEqual(["park", "water"]);
  expect(landscape.trees).toHaveLength(1);
  expect(landscape.hasCoastline).toBe(true);
});

test("takes a small sports pitch for a hard court", () => {
  const pitches = [square(1, { leisure: "pitch" }, { x: 0, z: 0 }, 20), square(2, { leisure: "pitch" }, { x: 100, z: 0 }, 80)];
  expect(buildLandscape({ elements: pitches }, AREA).surfaces.map(({ kind }) => kind)).toEqual(["court", "pitch"]);
});

test("finds the tag that a kind of green is mapped with", () => {
  expect(surfaceTags("scrub")).toEqual({ natural: "scrub" });
  expect(surfaceTags("cemetery")).toEqual({ landuse: "cemetery" });
  expect(surfaceTags("glacier")).toBeUndefined();
});
