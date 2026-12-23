import { expect, test } from "bun:test";
import settings from "../../config/scenery.json";
import type { City } from "../../src/world/city";
import type { OsmWay } from "../../src/world/osm";
import { flatCity, square, way } from "../flat-world";

const street = way(1, { highway: "residential" }, [{ x: -480, z: 480, node: 1 }, { x: 480, z: 480, node: 2 }]);
const houses = (height: number): OsmWay[] =>
  Array.from({ length: 100 }, (_, i) =>
    square(100 + i, { building: "yes", height: String(height) }, { x: (i % 10) * 90 - 440, z: Math.floor(i / 10) * 90 - 440 }, 20),
  );
const zone = (landuse: string) => square(90, { landuse }, { x: -495, z: -495 }, 990);

function greenShare({ cover }: City): number {
  const spots = Array.from({ length: 400 }, (_, i) => ({ x: (i % 20) * 45 - 430, z: Math.floor(i / 20) * 45 - 430 }));
  return spots.reduce((total, spot) => total + cover.greenShareAt(spot), 0) / spots.length;
}

test("ground is green by default and paved downtown and around warehouses", () => {
  const shares = [[], [...houses(8), zone("residential")], [...houses(8), zone("industrial")], [...houses(90), zone("commercial")]].map((scenery) =>
    greenShare(flatCity([street], scenery)),
  );
  const [empty, homes, industrial, downtown] = shares;
  expect(empty).toBeGreaterThan(0.9);
  expect(homes).toBeGreaterThan(0.75);
  expect(industrial).toBeLessThan(0.35);
  expect(downtown).toBeLessThan(0.3);
});

test("an industrial zone without buildings is still industrial", () => {
  const { cover } = flatCity([street], [zone("industrial")]);
  expect(cover.blockAt({ x: 0, z: 0 })).toBe(settings.blocks.industrial);
});

test("a pond in a wood in a park shows as water, whatever order they come in", () => {
  const nested = [
    square(10, { natural: "water" }, { x: -20, z: -20 }, 40),
    square(11, { natural: "wood" }, { x: -100, z: -100 }, 200),
    square(12, { leisure: "park" }, { x: -200, z: -200 }, 400),
  ];
  for (const scenery of [nested, nested.toReversed()]) {
    const { cover, ground } = flatCity([street], scenery);
    const kinds = [0, 60, 160].map((x) => cover.kindAt(ground.terrain.indexAt(x, 0)));
    expect(kinds).toEqual(["water", "wood", "park"]);
  }
});
