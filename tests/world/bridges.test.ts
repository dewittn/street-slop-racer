import { describe, expect, test } from "bun:test";
import { buildDecks, rampUpToBridges, type Deck } from "../../src/world/bridges";
import type { PlacedBuilding } from "../../src/world/city";
import { clearDecks } from "../../src/world/fit-streets";
import { Ground } from "../../src/world/ground";
import { buildRoadNetwork } from "../../src/world/road-network";
import { railsFor } from "../../src/world/walls";
import { AREA, flatTerrain, way } from "../flat-world";

const network = buildRoadNetwork(
  {
    elements: [
      way(1, { highway: "residential" }, [{ x: -200, z: 0, node: 1 }, { x: 200, z: 0, node: 2 }]),
      way(2, { highway: "primary" }, [{ x: 0, z: -300, node: 3 }, { x: 0, z: -120, node: 4 }]),
      way(3, { highway: "primary", bridge: "yes", layer: "1" }, [{ x: 0, z: -120, node: 4 }, { x: 0, z: 120, node: 5 }]),
      way(4, { highway: "primary" }, [{ x: 0, z: 120, node: 5 }, { x: 0, z: 300, node: 6 }]),
    ],
  },
  AREA,
);
const terrain = flatTerrain();
const STEEPEST_SHORT_BRIDGE = 0.3;
const ground = new Ground(terrain, buildDecks(network, terrain));

test("a bridge rises to clear the street below and meets the ground at both ends", () => {
  expect(ground.heightAt(0, 0, Infinity)).toBeGreaterThan(5);
  expect(ground.heightAt(0, -119, Infinity)).toBeLessThan(0.3);
  expect(ground.heightAt(0, 119, Infinity)).toBeLessThan(0.3);
});

test("a car below the bridge stays below it", () => {
  expect(ground.heightAt(0, 0, 0)).toBe(0);
});

test("rails guard only the raised part", () => {
  const [deck] = ground.decks;
  const rails = railsFor(deck, ground, network);
  expect(rails.length).toBeGreaterThan(10);
  expect(rails.every(({ a }) => Math.abs(a.z) < 115)).toBe(true);
});

test("buildings that cut through a bridge go, and those that fit below it stay", () => {
  const tower = { id: 1, floorY: 0, baseY: -1, topY: 40, ...block(-60) };
  const shed = { id: 2, floorY: 0, baseY: -1, topY: 3, ...block(0) };
  expect(clearDecks([tower, shed], ground.decks).map(({ id }) => id)).toEqual([2]);
});

describe("a short overpass", () => {
  const short = buildRoadNetwork(
    {
      elements: [
        way(1, { highway: "residential" }, [{ x: -200, z: 0, node: 1 }, { x: 200, z: 0, node: 2 }]),
        way(2, { highway: "primary" }, [{ x: 0, z: -300, node: 3 }, { x: 0, z: -12, node: 4 }]),
        way(3, { highway: "primary", bridge: "yes" }, [{ x: 0, z: -12, node: 4 }, { x: 0, z: 12, node: 5 }]),
        way(4, { highway: "primary" }, [{ x: 0, z: 12, node: 5 }, { x: 0, z: 300, node: 6 }]),
      ],
    },
    AREA,
  );

  test("clears the street by using the roads around it as ramps", () => {
    const ramped = rampUpToBridges(short);
    const raised = new Ground(terrain, buildDecks(ramped, terrain));
    expect(raised.heightAt(0, 0, Infinity)).toBeGreaterThan(5);
    expect(raised.heightAt(0, 0, 0)).toBe(0);
    expect(raised.heightAt(0, 100, Infinity)).toBeLessThan(0.3);
    expect(steepest(raised.decks)).toBeLessThan(STEEPEST_SHORT_BRIDGE);
  });

  test("becomes a level crossing, without rails, when it has no room to climb", () => {
    const level = new Ground(terrain, buildDecks(short, terrain));
    expect(level.heightAt(0, 0, Infinity)).toBeLessThan(0.3);
    expect(railsFor(level.decks[0], level, short)).toHaveLength(0);
  });
});

function steepest(decks: readonly Deck[]): number {
  return Math.max(...decks.flatMap(({ heights, step }) => heights.slice(1).map((height, i) => Math.abs(height - heights[i]) / step)));
}

function block(z: number): Omit<PlacedBuilding, "id" | "floorY" | "baseY" | "topY"> {
  const ring = [{ x: -6, z: z - 6 }, { x: 6, z: z - 6 }, { x: 6, z: z + 6 }, { x: -6, z: z + 6 }];
  return { ring, holes: [], center: { x: 0, z }, kind: "house", height: 3, raisedBy: 0, tint: "#ffffff", hasPitchedRoof: false };
}
