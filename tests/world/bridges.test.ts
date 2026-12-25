import { describe, expect, test } from "bun:test";
import settings from "../../config/bridges.json";
import type { Deck } from "../../src/world/bridges";
import type { PlacedBuilding } from "../../src/world/city";
import { clearDecks } from "../../src/world/fit-streets";
import type { Tags } from "../../src/world/osm";
import { flatCity, way } from "../flat-world";

const PRIMARY = { highway: "primary" };
const UNDER = way(1, { highway: "residential" }, [{ x: -200, z: 0, node: 1 }, { x: 200, z: 0, node: 2 }]);
const ROOM_M = settings.clearance.wantedM - 0.2;
const GROUND_M = 0.3;

const long = overpass(PRIMARY, 120);
const { ground } = long;

test("a bridge rises to clear the street below and meets the ground at both ends", () => {
  expect(ground.heightAt(0, 0, Infinity)).toBeGreaterThan(ROOM_M);
  expect(ground.heightAt(0, -399, Infinity)).toBeLessThan(GROUND_M);
  expect(ground.heightAt(0, 399, Infinity)).toBeLessThan(GROUND_M);
});

test("a car below the bridge stays below it", () => {
  expect(ground.heightAt(0, 0, 0)).toBe(0);
});

test("buildings that cut through a bridge go, and those that fit below it stay", () => {
  const tower = { id: 1, floorY: 0, baseY: -1, topY: 40, ...block(-60) };
  const shed = { id: 2, floorY: 0, baseY: -1, topY: 3, ...block(0) };
  expect(clearDecks([tower, shed], ground.decks).map(({ id }) => id)).toEqual([2]);
});

test("a short overpass uses the roads around it as ramps", () => {
  const short = overpass(PRIMARY, 12);
  expect(short.ground.heightAt(0, 0, Infinity)).toBeGreaterThan(ROOM_M);
  expect(short.ground.heightAt(0, 0, 0)).toBe(0);
  expect(short.ground.heightAt(0, 390, Infinity)).toBeLessThan(GROUND_M);
  expect(steepest(short.ground.decks)).toBeLessThan(settings.street.steepest);
});

test("a highway climbs more gently than a street", () => {
  const highway = overpass({ highway: "motorway" }, 12);
  expect(highway.ground.heightAt(0, 0, Infinity)).toBeGreaterThan(ROOM_M);
  expect(steepest(highway.ground.decks)).toBeLessThan(steepest(overpass(PRIMARY, 12).ground.decks));
});

test("the crest is round enough for a fast car", () => {
  const { decks } = overpass({ highway: "motorway" }, 12).ground;
  expect(sharpestCrest(decks)).toBeLessThan(1.3 / settings.highway.crestRadiusM);
});

test("a bridge between two crossroads that are too close becomes a level crossing without rails", () => {
  const side = (id: number, z: number, node: number) =>
    way(id, { highway: "residential" }, [{ x: -200, z, node: id * 10 }, { x: 0, z, node }, { x: 200, z, node: id * 10 + 1 }]);
  const level = overpass(PRIMARY, 12, [side(5, -12, 4), side(6, 12, 5)]);
  expect(level.ground.heightAt(0, 0, Infinity)).toBeLessThan(GROUND_M);
  expect(level.barriers.runs).toHaveLength(0);
});

describe("stacked bridges", () => {
  const { ground: stack } = flatCity(
    [
      UNDER,
      way(2, { highway: "motorway", bridge: "yes", layer: "1" }, [{ x: -400, z: -400, node: 11 }, { x: 400, z: 400, node: 12 }]),
      way(3, { highway: "motorway", bridge: "yes", layer: "2" }, [{ x: -400, z: 400, node: 13 }, { x: 400, z: -400, node: 14 }]),
    ],
    [],
  );

  test("leave room above the street and between the decks", () => {
    const lower = stack.roofAt(0, 0, 1)?.height ?? 0;
    const upper = stack.roofAt(0, 0, lower + 1)?.height ?? 0;
    expect(lower).toBeGreaterThan(ROOM_M);
    expect(upper - lower).toBeGreaterThan(ROOM_M);
  });
});

function overpass(tags: Tags, reach: number, extra: Parameters<typeof flatCity>[0] = []) {
  const [south, north] = [{ x: 0, z: -reach, node: 4 }, { x: 0, z: reach, node: 5 }];
  return flatCity(
    [
      UNDER,
      way(2, tags, [{ x: 0, z: -450, node: 3 }, south]),
      way(3, { ...tags, bridge: "yes", layer: "1" }, [south, north]),
      way(4, tags, [north, { x: 0, z: 450, node: 6 }]),
      ...extra,
    ],
    [],
  );
}

function steepest(decks: readonly Deck[]): number {
  return Math.max(...decks.flatMap(({ heights, step }) => heights.slice(1).map((height, i) => Math.abs(height - heights[i]) / step)));
}

function sharpestCrest(decks: readonly Deck[]): number {
  return Math.max(
    ...decks.flatMap(({ heights, step }) => {
      const reach = Math.max(1, Math.round(8 / step));
      const inner = heights.slice(reach, -reach);
      return inner.map((height, i) => (2 * height - heights[i] - heights[i + reach * 2]) / (reach * step) ** 2);
    }),
  );
}

function block(z: number): Omit<PlacedBuilding, "id" | "floorY" | "baseY" | "topY"> {
  const ring = [{ x: -6, z: z - 6 }, { x: 6, z: z - 6 }, { x: 6, z: z + 6 }, { x: -6, z: z + 6 }];
  return { ring, holes: [], center: { x: 0, z }, kind: "house", height: 3, raisedBy: 0, tint: "#ffffff", hasPitchedRoof: false, isDetached: false, isUpper: false, hasShops: false };
}
