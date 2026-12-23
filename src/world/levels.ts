import type { Point } from "../geo/projection";
import { deckHeightAt, type Deck } from "./bridges";
import type { RoadEdge } from "./road-network";
import type { Terrain } from "./terrain";

export class Levels {
  readonly #terrain: Terrain;
  readonly #decks: ReadonlyMap<number, Deck>;

  constructor(terrain: Terrain, decks: readonly Deck[]) {
    this.#terrain = terrain;
    this.#decks = new Map(decks.map((deck) => [deck.edge.id, deck]));
  }

  deckOf({ id }: RoadEdge): Deck | undefined {
    return this.#decks.get(id);
  }

  heightOn(edge: RoadEdge, s: number): number {
    const deck = this.deckOf(edge);
    if (deck) return deckHeightAt(deck, s);
    const { x, z } = edge.line.at(s);
    return this.#terrain.at(x, z);
  }

  standingOn(edge: RoadEdge, s: number, point: Point): number {
    return this.deckOf(edge) ? this.heightOn(edge, s) : this.landAt(point);
  }

  liftAt(edge: RoadEdge, s: number, { x, z }: Point): number {
    const deck = this.deckOf(edge);
    return deck ? deckHeightAt(deck, s) - this.#terrain.at(x, z) : 0;
  }

  landAt({ x, z }: Point): number {
    return this.#terrain.at(x, z);
  }

  isSolidUnder(edge: RoadEdge, s: number): boolean {
    const deck = this.deckOf(edge);
    if (!deck) return true;
    return deck.isSolid[Math.min(deck.isSolid.length - 1, Math.max(0, Math.round(s / deck.step)))];
  }
}
