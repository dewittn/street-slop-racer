import { describe, expect, test } from "bun:test";
import settings from "../../config/bridges.json";
import { deckHeightAt } from "../../src/world/bridges";
import type { City } from "../../src/world/city";
import type { OsmWay, Tags } from "../../src/world/osm";
import { flatCity, way } from "../flat-world";

const MOTORWAY = { highway: "motorway", lanes: "4" };
const LINK = { highway: "motorway_link", oneway: "yes" };
const PRIMARY = { highway: "primary" };
const STREET = { highway: "residential" };
const { leastM } = settings.clearance;
const HIGHWAY = way(1, MOTORWAY, [{ x: -450, z: 0, node: 1 }, { x: 450, z: 0, node: 2 }]);

describe("a bridge between two crossroads that are too close for it to climb", () => {
  const city = flatCity([HIGHWAY, ...betweenCrossroads("1")], []);

  test("clears the highway because the highway goes down", () => {
    expect(room(city, 0, 0)).toBeGreaterThan(leastM);
    expect(lowest(city, 0, 0)).toBeLessThan(-1);
  });

  test("leaves the crossroads and the rest of the highway where they were", () => {
    for (const z of [-22, 22]) expect(city.ground.heightAt(100, z, Infinity)).toBeCloseTo(0, 0);
    for (const x of [-400, 400]) expect(city.ground.heightAt(x, 0, Infinity)).toBeCloseTo(0, 0);
  });

  test("gives the highway an even slope in and out of the dip", () => {
    expect(steepest(city, 1)).toBeLessThan(settings.highway.steepest);
  });
});

test("a crossing that can't be cleared leaves no cliff in either road", () => {
  const viaduct = way(1, { ...PRIMARY, bridge: "yes", layer: "1" }, [{ x: -200, z: 0, node: 1 }, { x: 200, z: 0, node: 2 }]);
  const city = flatCity([viaduct, ...betweenCrossroads("2")], []);
  for (const { edge } of city.ground.decks) expect(steepest(city, edge.id)).toBeLessThan(settings.street.steepest + 0.02);
});

test("a bridge that starts at a fork with a street still climbs", () => {
  const fork = { x: 0, z: -60, node: 10 };
  const city = flatCity(
    [
      HIGHWAY,
      way(2, LINK, [{ x: 0, z: -400, node: 11 }, fork]),
      way(3, STREET, [{ x: -200, z: -110, node: 12 }, fork]),
      way(4, { ...LINK, bridge: "yes", layer: "1" }, [fork, { x: 0, z: 60, node: 13 }]),
      way(5, LINK, [{ x: 0, z: 60, node: 13 }, { x: 0, z: 400, node: 14 }]),
    ],
    [],
  );
  expect(room(city, 0, 0)).toBeGreaterThan(settings.clearance.wantedM - 1);
  expect(lowest(city, 0, 0)).toBeGreaterThan(-0.5);
});

test("a bridge that joins the highway it has just crossed doesn't lift that highway with it", () => {
  const end = { x: 0, z: 30, node: 20 };
  const start = { x: 0, z: -200, node: 21 };
  const join = { x: 60, z: 0, node: 30 };
  const city = flatCity(
    [
      way(1, MOTORWAY, [{ x: -450, z: 0, node: 1 }, join, { x: 450, z: 0, node: 2 }]),
      way(2, MOTORWAY, [{ x: 450, z: -20, node: 3 }, { x: -450, z: -20, node: 4 }]),
      way(3, { ...PRIMARY, bridge: "yes", layer: "1" }, [start, end]),
      way(4, LINK, [end, { x: 20, z: 18, node: 24 }, join]),
      way(5, PRIMARY, [{ x: 0, z: -440, node: 25 }, start]),
    ],
    [],
  );
  const heights = roadsAt(city, 0, 0);
  expect(heights).toHaveLength(2);
  expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(settings.clearance.wantedM - 1);
  expect(Math.min(...heights)).toBeLessThan(5.5);
});

test("a viaduct that runs above a street clears it all the way", () => {
  const city = flatCity(
    [
      way(1, STREET, [{ x: -200, z: 9, node: 1 }, { x: 200, z: 9, node: 2 }]),
      way(2, { ...MOTORWAY, bridge: "yes", layer: "1" }, [{ x: -450, z: 0, node: 3 }, { x: 450, z: 0, node: 4 }]),
    ],
    [],
  );
  for (let x = -100; x <= 100; x += 20) expect(room(city, x, 5)).toBeGreaterThan(leastM);
});

test("a bridge over the sea doesn't dip below the water where it is low", () => {
  const shore = way(9, { natural: "coastline" }, [{ x: 450, z: 40, node: 90 }, { x: -450, z: 40, node: 91 }]);
  const city = flatCity([way(1, { ...MOTORWAY, bridge: "yes", layer: "1" }, [{ x: -450, z: 0, node: 1 }, { x: 450, z: 0, node: 2 }])], [shore], (x) => (Math.abs(x) < 80 ? 0 : -3));
  for (let x = -400; x <= 400; x += 10) expect(city.ground.heightAt(x, 0, Infinity)).toBeGreaterThan(city.ground.terrain.seaLevel + 0.5);
});

function betweenCrossroads(layer: string): OsmWay[] {
  const side = (id: number, z: number, node: number) =>
    way(id, STREET, [{ x: -200, z, node: id * 10 }, { x: 0, z, node }, { x: 200, z, node: id * 10 + 1 }]);
  return [...overpass(PRIMARY, 22, layer), side(5, -22, 4), side(6, 22, 5)];
}

function overpass(tags: Tags, reach: number, layer: string): OsmWay[] {
  const [north, south] = [{ x: 0, z: -reach, node: 4 }, { x: 0, z: reach, node: 5 }];
  return [
    way(2, tags, [{ x: 0, z: -450, node: 3 }, north]),
    way(3, { ...tags, bridge: "yes", layer }, [north, south]),
    way(4, tags, [south, { x: 0, z: 450, node: 6 }]),
  ];
}

function lowest(city: City, x: number, z: number): number {
  return Math.min(city.ground.terrain.at(x, z), ...roadsAt(city, x, z));
}

function roadsAt({ ground }: City, x: number, z: number): number[] {
  const decks = ground.decks.filter(({ line, edge }) => line.nearest({ x, z }).distance < edge.halfWidth);
  return decks.map((deck) => deckHeightAt(deck, deck.line.nearest({ x, z }).s));
}

function room(city: City, x: number, z: number): number {
  const { ground } = city;
  return ground.heightAt(x, z, Infinity) - ground.heightAt(x, z, lowest(city, x, z));
}

function steepest({ ground }: City, edgeId: number): number {
  const decks = ground.decks.filter(({ edge }) => edge.id === edgeId);
  return Math.max(...decks.flatMap(({ heights, step }) => heights.slice(1).map((height, i) => Math.abs(height - heights[i]) / step)));
}
