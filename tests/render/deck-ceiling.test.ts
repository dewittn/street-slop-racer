import { expect, test } from "bun:test";
import settings from "../../config/bridges.json";
import { highestEye } from "../../src/render/race/deck-ceiling";
import type { Ground, Roof } from "../../src/world/ground";

const DECK_Y = 8;
const MARGIN = 0.3;
const underside = DECK_Y - settings.slabM - MARGIN;
const ground = {
  roofAt: (x: number, _z: number, above: number): Roof | undefined => (x > 0 && above < DECK_Y ? { height: DECK_Y, dirX: 0, dirZ: 1 } : undefined),
} as unknown as Ground;

test("nothing limits the camera in the open", () => {
  expect(highestEye(ground, { x: -20, z: 0 }, { x: -14, y: 1, z: 0 }, MARGIN).ahead).toBe(Infinity);
});

test("under a bridge the camera stays below the deck", () => {
  expect(highestEye(ground, { x: 4, z: 0 }, { x: 10, y: 1, z: 0 }, MARGIN).here).toBeCloseTo(underside);
});

test("before the bridge the camera sinks far enough to see under the deck", () => {
  const { here, ahead } = highestEye(ground, { x: -2, z: 0 }, { x: 4, y: 5.6, z: 0 }, MARGIN);
  expect(here).toBe(Infinity);
  expect(ahead).toBeLessThan(DECK_Y + 1);
});

test("a deck below the car is no ceiling", () => {
  expect(highestEye(ground, { x: 4, z: 0 }, { x: 10, y: DECK_Y + 1, z: 0 }, MARGIN).here).toBe(Infinity);
});
