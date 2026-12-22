import type { Point } from "../geo/projection";
import { deckHeightAt, type Deck } from "../world/bridges";
import type { City } from "../world/city";
import type { RoadHit } from "../world/road-index";
import type { RoadEdge } from "../world/road-network";

export type RoadSpot = { edge: RoadEdge; s: number; gap: number; y: number };

const SEARCH_RADII_M = [20, 60, 200];
const LEVEL_SLACK_M = 2.5;
const LEVEL_WEIGHT = 4;

export class RoadLocator {
  readonly #city: City;
  readonly #decks: Map<number, Deck>;

  constructor(city: City) {
    this.#city = city;
    this.#decks = new Map(city.ground.decks.map((deck) => [deck.edge.id, deck]));
  }

  find(place: Point & { y: number }, accepts: (edge: RoadEdge) => boolean): RoadSpot | undefined {
    const misfit = ({ gap, y }: RoadSpot) => gap + LEVEL_WEIGHT * Math.max(0, Math.abs(y - place.y) - LEVEL_SLACK_M);
    return this.#closest(place, accepts, misfit);
  }

  heightOnRoute(point: Point, edgeIds: readonly number[]): number | undefined {
    return this.#closest(point, ({ id }) => edgeIds.includes(id), ({ gap }) => gap)?.y;
  }

  heightOn(edge: RoadEdge, s: number): number {
    const deck = this.#decks.get(edge.id);
    if (deck) return deckHeightAt(deck, s);
    const { x, z } = edge.line.at(s);
    return this.#city.ground.terrain.at(x, z);
  }

  #closest(point: Point, accepts: (edge: RoadEdge) => boolean, cost: (spot: RoadSpot) => number): RoadSpot | undefined {
    for (const radius of SEARCH_RADII_M) {
      const spots = this.#city.roads
        .hitsNear(point, radius)
        .filter(({ edge }) => accepts(edge))
        .map((hit) => this.#toSpot(hit));
      if (spots.length > 0) return spots.reduce((best, spot) => (cost(spot) < cost(best) ? spot : best));
    }
    return undefined;
  }

  #toSpot({ edge, s, distance }: RoadHit): RoadSpot {
    return { edge, s, gap: Math.max(0, distance - edge.halfWidth), y: this.heightOn(edge, s) };
  }
}
