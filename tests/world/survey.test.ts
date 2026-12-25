import { describe, expect, test } from "bun:test";
import type { CitySurvey } from "../../src/world/city";
import { buildBuildings } from "../../src/world/buildings";
import { buildCity } from "../../src/world/build-city";
import type { OsmData, Tags } from "../../src/world/osm";
import { buildRoadNetwork } from "../../src/world/road-network";
import { packTrees, TreeSurvey, type SurveyedTree } from "../../src/world/tree-survey";
import { AREA, flatTerrain, square, way, levelTerrain } from "../flat-world";

const WHOLE = { minX: -500, maxX: 500, minZ: -500, maxZ: 500 };
const street = way(1, { highway: "residential", name: "Elm Street" }, [{ x: -480, z: 0, node: 1 }, { x: 480, z: 0, node: 2 }]);
const surveyOf = (trees: SurveyedTree[]) => new TreeSurvey(new Uint8Array(packTrees(trees)).buffer);
const kindOf = (elements: OsmData["elements"]) => buildBuildings({ elements }, AREA)[0];
const home = (id: number, x: number, tags: Tags = {}) => square(id, { building: "yes", ...tags }, { x, z: 40 }, 10);

function cityWith(scenery: OsmData["elements"], survey: CitySurvey) {
  const { shape, heights } = flatTerrain();
  const network = buildRoadNetwork({ elements: [street] }, AREA);
  return buildCity({ area: AREA, network, scenery: { elements: scenery }, terrain: levelTerrain({ shape, heights }), drivingSide: "right", survey });
}

describe("surveyed trees", () => {
  const oak = { x: 100, z: 60, heightM: 20, crownM: 7 };

  test("stand where they really are, at their real size, and nothing is guessed", () => {
    const trees = cityWith([], { trees: surveyOf([oak]) }).props.treesWithin(WHOLE);
    expect(trees).toHaveLength(1);
    expect(trees[0]).toMatchObject({ x: 100, z: 60, size: { heightM: 20 }, habitat: "yard" });
    expect(trees[0].size?.crownM).toBeCloseTo(7, 1);
  });

  test("move off the road, and are left out in the middle of a building", () => {
    const hall = square(50, { building: "yes", height: "20" }, { x: 180, z: 60 }, 80);
    const city = cityWith([hall], { trees: surveyOf([{ ...oak, z: 3 }, { ...oak, x: 220, z: 100 }]) });
    const trees = city.props.treesWithin(WHOLE);
    expect(trees).toHaveLength(1);
    expect(city.roads.isClearOfRoads(trees[0], 0.8)).toBe(true);
    expect(trees[0].habitat).toBe("street");
  });

  test("also stand past the edge, where the ground goes on", () => {
    const far = { ...oak, x: 700 };
    const beyond = { minX: 600, maxX: 800, minZ: 0, maxZ: 200 };
    expect(cityWith([], { trees: surveyOf([far]) }).props.treesWithin(beyond)).toHaveLength(1);
    expect(cityWith([], {}).props.treesWithin(beyond)).toEqual([]);
  });

  test("never share a number with guessed ones, so old replays fell no wrong tree", () => {
    const guessed = cityWith([], {}).props.treesWithin(WHOLE);
    const known = cityWith([], { trees: surveyOf([oak]) }).props.treesWithin(WHOLE);
    expect(Math.max(...guessed.map(({ id }) => id))).toBeLessThan(known[0].id);
  });
});

test("ground is green where the photo is green and paved where it looks like the street", () => {
  const { shape } = flatTerrain();
  const greenness = new Uint8Array(shape.cells ** 2).map((_, i) => {
    const [x, z] = [(i % shape.cells) * shape.cellSize - shape.half, Math.floor(i / shape.cells) * shape.cellSize - shape.half];
    return x > 0 && Math.abs(z) > 8 ? 210 : 125;
  });
  const { cover } = cityWith([], { greenness });
  expect(cover.greenShareAt({ x: 200, z: 100 })).toBe(1);
  expect(cover.greenShareAt({ x: -200, z: 100 })).toBe(0);
});

test("guessed trees don't depend on the photo, so every computer in an online race plants the same ones", () => {
  const { shape } = flatTerrain();
  const homes = Array.from({ length: 12 }, (_, i) => home(i + 1, i * 30 - 180));
  const greenness = new Uint8Array(shape.cells ** 2).fill(125);
  const plain = cityWith(homes, {}).props.treesWithin(WHOLE);
  expect(plain.length).toBeGreaterThan(0);
  expect(cityWith(homes, { greenness }).props.treesWithin(WHOLE)).toEqual(plain);
});

describe("known uses", () => {
  test("a family home standing alone is a house with a pitched roof", () => {
    const alone = kindOf([home(1, 0, { "survey:use": "Multi - Family Dwelling", height: "11" })]);
    expect(alone).toMatchObject({ kind: "house", isDetached: true, hasPitchedRoof: true });
  });

  test("the same home between neighbours is a row house", () => {
    const row = [0, 10, 20].map((x, i) => home(i + 1, x, { "survey:use": "Single Family Dwelling", height: "11" }));
    const [, middle] = buildBuildings({ elements: row }, AREA);
    expect(middle).toMatchObject({ kind: "rowhouse", isDetached: false });
  });

  test("shops, churches and car parks look like themselves", () => {
    expect(kindOf([home(1, 0, { "survey:use": "Retail Trade", height: "6" })])).toMatchObject({ kind: "shop", hasShops: true });
    expect(kindOf([home(1, 0, { "survey:use": "Religious" })]).kind).toBe("church");
    expect(kindOf([home(1, 0, { "survey:use": "Parking" })]).kind).toBe("parking");
  });

  test("the map's own tag wins", () => {
    expect(kindOf([home(1, 0, { building: "school", "survey:use": "Retail Trade" })]).kind).toBe("civic");
  });
});

test("an unknown height follows the known neighbours of the same size", () => {
  const known = [0, 20, 40, 60].map((x, i) => home(i + 1, x, { height: "12.5" }));
  const [unknown] = buildBuildings({ elements: [home(9, 80), ...known] }, AREA);
  expect(unknown.height).toBe(12.5);
});
