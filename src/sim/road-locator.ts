import type { Point } from "../geo/projection";
import { deckHeightAt, type Deck } from "../world/bridges";
import type { City } from "../world/city";
import type { RoadHit } from "../world/road-index";
import { reachAt, type RoadEdge } from "../world/road-network";

export type RoadSpot = { edge: RoadEdge; s: number; gap: number; y: number };

const SEARCH_RADII_M = [20, 60, 200];
const ROUTE_REACH_M = 30;
const OVERHEAD = { slackM: 1.5, weight: 20 };
const JUMPED_OVER = { slackM: 2.5, weight: 4 };
const STAY_BONUS_M = 9;
const SAME_FIT_M = 0.5;

export class RoadLocator {
  readonly #city: City;
  readonly #decks: Map<number, Deck>;

  constructor(city: City) {
    this.#city = city;
    this.#decks = new Map(city.ground.decks.map((deck) => [deck.edge.id, deck]));
  }

  spotsUnder(place: Point & { y: number }, accepts: (edge: RoadEdge) => boolean, current?: RoadEdge): RoadSpot[] {
    const misfit = ({ edge, gap, y }: RoadSpot) => {
      const stays = current !== undefined && isConnected(edge, current);
      return gap + levelMisfit(y - place.y) - (stays ? STAY_BONUS_M : 0);
    };
    let spots: RoadSpot[] = [];
    let best = Infinity;
    for (const radius of SEARCH_RADII_M) {
      spots = this.#spotsWithin(place, radius, accepts);
      best = Math.min(...spots.map(misfit));
      if (best < radius) break;
    }
    return spots.filter((spot) => misfit(spot) < best + SAME_FIT_M);
  }

  heightOnRoute(point: Point, edgeIds: readonly number[]): number | undefined {
    const [nearest] = this.#spotsWithin(point, ROUTE_REACH_M, ({ id }) => edgeIds.includes(id));
    return nearest?.y;
  }

  heightOn(edge: RoadEdge, s: number): number {
    const deck = this.#decks.get(edge.id);
    if (deck) return deckHeightAt(deck, s);
    const { x, z } = edge.line.at(s);
    return this.#city.ground.terrain.at(x, z);
  }

  #spotsWithin(point: Point, radius: number, accepts: (edge: RoadEdge) => boolean): RoadSpot[] {
    const hits = this.#city.roads.hitsNear(point, radius).filter(({ edge }) => accepts(edge));
    return hits.map((hit) => this.#toSpot(hit));
  }

  #toSpot({ edge, s, side, distance }: RoadHit): RoadSpot {
    return { edge, s, gap: Math.max(0, distance - reachAt(edge, s, side)), y: this.heightOn(edge, s) };
  }
}

function isConnected(a: RoadEdge, b: RoadEdge): boolean {
  return a.from === b.from || a.from === b.to || a.to === b.from || a.to === b.to;
}

function levelMisfit(roadAboveCar: number): number {
  const { slackM, weight } = roadAboveCar > 0 ? OVERHEAD : JUMPED_OVER;
  return weight * Math.max(0, Math.abs(roadAboveCar) - slackM);
}
