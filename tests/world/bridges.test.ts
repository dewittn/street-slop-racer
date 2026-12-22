import { expect, test } from "bun:test";
import { buildDecks } from "../../src/world/bridges";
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

test("a short overpass stays gentle enough to drive over", () => {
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
  const [{ heights, step }] = buildDecks(short, terrain);
  const slopes = heights.slice(1).map((height, i) => Math.abs(height - heights[i]) / step);
  expect(Math.max(...slopes)).toBeLessThan(STEEPEST_SHORT_BRIDGE);
  expect(Math.max(...heights)).toBeGreaterThan(1);
});
