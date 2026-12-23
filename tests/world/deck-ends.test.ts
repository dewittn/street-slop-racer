import { expect, test } from "bun:test";
import type { Deck } from "../../src/world/bridges";
import { DeckEnds } from "../../src/world/deck-ends";
import { flatCity, way } from "../flat-world";

const joint = { x: 0, z: 0, node: 2 };
const { decks } = flatCity(
  [
    way(1, { highway: "motorway", lanes: "6" }, [{ x: -300, z: 0, node: 1 }, joint]),
    way(2, { highway: "motorway", lanes: "2" }, [joint, { x: 300, z: 0, node: 3 }]),
  ],
  [],
).ground;
const ends = new DeckEnds(decks);
const [wide, narrow] = decks.toSorted((a, b) => b.edge.halfWidth - a.edge.halfWidth);

test("a road is as wide as it is along its length, and at a joint", () => {
  expect(widthAt(wide, -100)).toBe(wide.edge.halfWidth);
  expect(widthAt(wide, 0.5)).toBe(wide.edge.halfWidth);
});

test("past a joint a wide road is no wider than the narrow one it meets", () => {
  expect(widthAt(wide, 3)).toBe(narrow.edge.halfWidth);
});

test("past a dead end there is no road", () => {
  expect(widthAt(wide, -302)).toBeUndefined();
});

function widthAt(deck: Deck, x: number): number | undefined {
  const point = { x, z: 0 };
  return ends.halfWidthAt(deck, deck.line.nearest(point), point);
}
