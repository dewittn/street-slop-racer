import { describe, expect, test } from "bun:test";
import type { Point } from "../../src/geo/projection";
import { buildBuildings } from "../../src/world/buildings";
import { narrowRoads, openPassages } from "../../src/world/fit-streets";
import { parseCount, parseMetres, type Tags } from "../../src/world/osm";
import { buildRoadNetwork } from "../../src/world/road-network";
import { AREA, crossroads, way } from "../flat-world";

function block(id: number, tags: Tags, { x, z }: Point, size = 20) {
  const corners = [{ x, z }, { x: x + size, z }, { x: x + size, z: z + size }, { x, z: z + size }, { x, z }];
  return way(id, tags, corners.map((corner, i) => ({ ...corner, node: id * 10 + (i % 4) })));
}

describe("buildBuildings", () => {
  test("prefers measured height, then levels, then a guess", () => {
    const [measured, counted, guessed] = buildBuildings(
      {
        elements: [
          block(1, { building: "yes", height: "31.5", "building:levels": "2" }, { x: 0, z: 0 }),
          block(2, { building: "apartments", "building:levels": "5" }, { x: 50, z: 0 }),
          block(3, { building: "house" }, { x: 100, z: 0 }, 12),
        ],
      },
      AREA,
    );
    expect(measured.height).toBe(31.5);
    expect(counted.height).toBeCloseTo(17.1, 5);
    expect(guessed.height).toBeGreaterThan(3);
    expect(guessed).toMatchObject({ kind: "house", hasPitchedRoof: true });
  });

  test("skips roofs, demolished and underground buildings", () => {
    const elements = [
      block(1, { building: "roof" }, { x: 0, z: 0 }),
      block(2, { building: "demolished" }, { x: 0, z: 0 }),
      block(3, { building: "yes", location: "underground" }, { x: 0, z: 0 }),
      block(4, { amenity: "parking" }, { x: 0, z: 0 }),
    ];
    expect(buildBuildings({ elements }, AREA)).toHaveLength(0);
  });
});

describe("fitting streets between buildings", () => {
  const network = buildRoadNetwork(crossroads(), AREA);

  test("a tall building over a street becomes an archway and a low one is removed", () => {
    const over = (height: string) => buildBuildings({ elements: [block(1, { building: "yes", height }, { x: 100, z: -10 })] }, AREA);
    expect(openPassages(over("20"), network)[0].raisedBy).toBeGreaterThan(5);
    expect(openPassages(over("5"), network)).toHaveLength(0);
  });

  test("every part of a building over a street makes way", () => {
    const part = (id: number, height: string) => block(id, { building: "yes", height }, { x: 100, z: -10 });
    const opened = openPassages(buildBuildings({ elements: [part(1, "20"), part(2, "35"), part(3, "5")] }, AREA), network);
    expect(opened).toHaveLength(2);
    expect(opened.every(({ raisedBy }) => raisedBy > 5)).toBe(true);
  });

  test("a street narrows beside a building that sits on its edge", () => {
    const buildings = buildBuildings({ elements: [block(1, { building: "yes" }, { x: 100, z: 4 })] }, AREA);
    const widthOf = (roads: typeof network) => Math.min(...roads.edges.filter((edge) => edge.name === "West Street").map((edge) => edge.halfWidth));
    expect(widthOf(narrowRoads(network, buildings))).toBeCloseTo(3.6, 1);
    expect(widthOf(network)).toBeGreaterThan(5);
  });
});

test("measurements accept feet and reject nonsense", () => {
  expect(parseMetres("10 ft")).toBeCloseTo(3.048, 3);
  expect(parseMetres("tall")).toBeUndefined();
  expect(parseMetres("-4")).toBeUndefined();
  expect(parseMetres(undefined)).toBeUndefined();
  expect(parseCount("4")).toBe(4);
  expect(parseCount("many")).toBeUndefined();
});
