import { beforeAll, describe, expect, test } from "bun:test";
import settings from "../../config/scenery.json";
import { isInsidePolygon } from "../../src/geo/polygon";
import type { City, Prop } from "../../src/world/city";
import type { OsmWay, Tags } from "../../src/world/osm";
import { flatCity, square, way } from "../flat-world";
import { loadRussianHill } from "../russian-hill";

const HALF_M = 500;
const WHOLE = { minX: -HALF_M, maxX: HALF_M, minZ: -HALF_M, maxZ: HALF_M };
const street = way(1, { highway: "residential" }, [{ x: -480, z: 0, node: 1 }, { x: 480, z: 0, node: 2 }]);
const bridge = way(2, { highway: "primary", bridge: "yes", layer: "1" }, [{ x: 200, z: -300, node: 3 }, { x: 200, z: 300, node: 4 }]);
const treesIn = (city: City) => city.props.treesWithin(WHOLE);
const FIELD = { x: -470, z: 60, size: 380 };
const field = (tags: Tags) => square(50, tags, FIELD, FIELD.size);
const treesOn = (tags: Tags) => {
  const margin = 5;
  const [minX, minZ, size] = [FIELD.x + margin, FIELD.z + margin, FIELD.size - margin * 2];
  return flatCity([street], [field(tags)]).props.treesWithin({ minX, maxX: minX + size, minZ, maxZ: minZ + size }).length;
};

function blockOf(landuse: string, height: number): OsmWay[] {
  const houses = Array.from({ length: 48 }, (_, i) =>
    square(100 + i, { building: "yes", height: String(height) }, { x: (i % 24) * 38 - 450, z: i < 24 ? 12 : -30 }, 16),
  );
  return [...houses, square(90, { landuse }, { x: -495, z: -495 }, 990)];
}

describe("trees", () => {
  let hill: City;
  beforeAll(async () => {
    hill = await loadRussianHill();
  });

  test("stand clear of roads, walls and water", () => {
    const { buildings, roads, landscape, half } = hill;
    const trees = hill.props.treesWithin({ minX: -half, maxX: half, minZ: -half, maxZ: half });
    const ponds = landscape.surfaces.filter(({ kind }) => kind === "water");
    expect(trees.filter((tree) => !roads.isClearOfRoads(tree, 0.5))).toEqual([]);
    expect(trees.filter((tree) => [...buildings, ...ponds].some((solid) => isInsidePolygon(tree, solid)))).toEqual([]);
  });

  test("are the same whoever asks first, and each has its own id", async () => {
    const other = await loadRussianHill();
    const corner = { minX: 100, maxX: 260, minZ: -240, maxZ: -40 };
    const first = other.props.treesWithin(corner);
    hill.props.treesWithin({ ...corner, minX: -500 });
    expect(first.length).toBeGreaterThan(5);
    expect(hill.props.treesWithin(corner)).toEqual(first);
    expect(new Set(first.map(({ id }) => id)).size).toBe(first.length);
  });

  test("that are drawn are the ones a car hits", () => {
    const box = { minX: -100, maxX: 100, minZ: -100, maxZ: 100 };
    const hit = new Set<Prop>();
    for (let x = -96; x <= 96; x += 6) {
      for (let z = -96; z <= 96; z += 6) hill.props.forEachNear(x, z, 4.5, (prop) => hit.add(prop));
    }
    const drawn = [...hill.props.treesWithin(box), ...hill.props.fixturesWithin(box)];
    expect(drawn.filter((prop) => !hit.has(prop))).toEqual([]);
    expect(drawn.every(({ id, kind }) => hill.props.kindOf(id) === kind)).toBe(true);
  });

  test("keep off bridges and out from under them", () => {
    const city = flatCity([street, bridge], [field({ leisure: "park" }), square(51, { natural: "wood" }, { x: 100, z: 60 }, 300)]);
    const crowding = treesIn(city).filter(({ x, z }) => Math.abs(x - 200) < 7 && Math.abs(z) < 300);
    expect(treesIn(city).length).toBeGreaterThan(200);
    expect(crowding).toEqual([]);
  });

  test("grow densest in woods and not at all on sports fields", () => {
    const [wood, park, pitch] = [treesOn({ natural: "wood" }), treesOn({ leisure: "park" }), treesOn({ leisure: "pitch" })];
    expect(wood).toBeGreaterThan(park * 2);
    expect(park).toBeGreaterThan(600);
    expect(pitch).toBe(0);
  });

  test("line homes more than towers and warehouses", () => {
    const [homes, towers, warehouses] = [blockOf("residential", 8), blockOf("commercial", 120), blockOf("industrial", 8)].map(
      (block) => treesIn(flatCity([street], block)).filter(({ habitat }) => habitat === "street").length,
    );
    expect(homes).toBeGreaterThan(towers * 1.5);
    expect(homes).toBeGreaterThan(warehouses * 2.5);
  });

  test("mapped one by one are kept where they stand", () => {
    const spot = { x: 20, z: 5.2 + settings.streetTrees.kerbGapM + 1 };
    const [corner] = way(9, {}, [{ ...spot, node: 9 }]).geometry;
    const city = flatCity([street], [{ type: "node", id: 9, ...corner, tags: { natural: "tree" } }]);
    const close = treesIn(city).filter(({ x, z }) => Math.hypot(x - spot.x, z - spot.z) < 0.5);
    expect(close).toHaveLength(1);
  });
});

test("bushes stay clear of roads and walls", async () => {
  const hill = await loadRussianHill();
  const bushes = hill.props.bushCells({ minX: -300, maxX: 300, minZ: -300, maxZ: 300 }).flatMap((grow) => grow());
  expect(bushes.length).toBeGreaterThan(300);
  expect(bushes.filter((bush) => !hill.roads.isClearOfRoads(bush, 3.5))).toEqual([]);
  expect(bushes.filter((bush) => hill.buildings.some((building) => isInsidePolygon(bush, building)))).toEqual([]);
});
