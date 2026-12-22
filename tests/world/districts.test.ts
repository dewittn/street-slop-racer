import { describe, expect, test } from "bun:test";
import settings from "../../config/buildings.json";
import type { Point } from "../../src/geo/projection";
import { buildBuildings } from "../../src/world/buildings";
import type { OsmWay, Tags } from "../../src/world/osm";
import { AREA, way } from "../flat-world";

const SAMPLES = 30;
const BIG_M = 22;
const SMALL_M = 10;

function square(id: number, tags: Tags, { x, z }: Point, size: number): OsmWay {
  const corners = [{ x, z }, { x: x + size, z }, { x: x + size, z: z + size }, { x, z: z + size }, { x, z }];
  return way(id, tags, corners.map((corner, i) => ({ ...corner, node: id * 10 + (i % 4) })));
}

function spread(tags: Tags, size: number, spacing: number, firstId = 1): OsmWay[] {
  return Array.from({ length: SAMPLES }, (_, i) =>
    square(firstId + i, tags, { x: (i % 6) * spacing - 200, z: Math.floor(i / 6) * spacing - 200 }, size),
  );
}

function kindsOf(elements: OsmWay[], size: number): Set<string> {
  const buildings = buildBuildings({ elements }, AREA).filter(({ ring }) => Math.abs(ring[0].x - ring[1].x) > size - 1);
  return new Set(buildings.map(({ kind }) => kind));
}

const zone = (landuse: string, size = 900, id = 900) => square(id, { landuse }, { x: -size / 2, z: -size / 2 }, size);
const big = (tags: Tags = {}) => spread({ building: "yes", ...tags }, BIG_M, 60);

describe("a building without a label", () => {
  test("follows the zone it stands in", () => {
    expect(kindsOf([...big(), zone("residential")], BIG_M)).toEqual(new Set(["apartments"]));
    expect(kindsOf([...big(), zone("industrial")], BIG_M)).toEqual(new Set(["industrial", "brick"]));
    expect(kindsOf([...big(), zone("school")], BIG_M)).toEqual(new Set(["civic"]));
  });

  test("follows the smaller of two zones", () => {
    const [building] = buildBuildings({ elements: [square(1, { building: "yes" }, { x: 0, z: 0 }, BIG_M), zone("residential"), zone("commercial", 100, 901)] }, AREA);
    expect(building).toMatchObject({ kind: "commercial", district: "commercial" });
  });

  test("is a home among homes, even without a zone", () => {
    const homes = spread({ building: "yes" }, SMALL_M, 60, 100).map((home, i) => square(200 + i, home.tags ?? {}, { x: (i % 6) * 60 - 170, z: Math.floor(i / 6) * 60 - 200 }, SMALL_M));
    const moreHomes = homes.map((_, i) => square(300 + i, { building: "yes" }, { x: (i % 6) * 60 - 170, z: Math.floor(i / 6) * 60 - 180 }, SMALL_M));
    expect(kindsOf([...big(), ...homes, ...moreHomes], BIG_M)).toEqual(new Set(["apartments"]));
  });

  test("is still guessed where nothing around it is known", () => {
    expect(kindsOf(big(), BIG_M)).toEqual(new Set(["brick", "apartments"]));
  });
});

describe("a building with a label", () => {
  test("keeps it, whatever the zone says", () => {
    expect(kindsOf([...big({ building: "warehouse" }), zone("residential")], BIG_M)).toEqual(new Set(["industrial"]));
    expect(kindsOf([...big({ building: "apartments" }), zone("industrial")], BIG_M)).toEqual(new Set(["apartments"]));
  });

  test("stays what it is when it is a tower", () => {
    expect(kindsOf(big({ building: "apartments", height: "70" }), BIG_M)).toEqual(new Set(["highrise"]));
    expect(kindsOf(big({ building: "church", height: "60" }), BIG_M)).toEqual(new Set(["civic"]));
    expect(kindsOf(big({ building: "office", height: "70" }), BIG_M)).toEqual(new Set(["tower", "commercial"]));
  });
});

test("districts only use kinds that exist, and homes never look like work", () => {
  const kinds = Object.keys(settings.kinds);
  for (const sizes of Object.values(settings.districts)) {
    for (const kind of Object.values(sizes).flat()) expect(kinds).toContain(kind);
  }
  const homes = Object.values(settings.districts.homes).flat();
  for (const kind of ["brick", "commercial", "tower", "industrial"]) expect(homes).not.toContain(kind);
});
