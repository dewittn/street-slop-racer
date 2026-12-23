import { boxOf } from "../geo/polygon";
import type { Nearest } from "../geo/polyline";
import type { Point } from "../geo/projection";
import { SpatialGrid } from "../geo/spatial-grid";
import { deckHeightAt, type Deck } from "./bridges";
import type { Terrain } from "./terrain";

const GRID_CELL_M = 25;
const STEP_UP_M = 1.4;
const DECK_EDGE_M = 0.4;
const ROOF_EDGE_M = 1.4;
const PAST_END_M = 0.01;
const LEAST_DROP_M = 0.25;
const BURIED_M = 0.9;

export type Roof = { height: number; dirX: number; dirZ: number };

export class Ground {
  readonly terrain: Terrain;
  readonly decks: readonly Deck[];
  readonly #deckGrid = new SpatialGrid<Deck>(GRID_CELL_M);

  constructor(terrain: Terrain, decks: readonly Deck[]) {
    this.terrain = terrain;
    this.decks = decks;
    for (const deck of decks) this.#insertDeck(deck);
  }

  heightAt(x: number, z: number, currentY: number): number {
    const land = this.terrain.at(x, z);
    if (this.decks.length === 0) return land;
    let paved = -Infinity;
    let pastEnd = -Infinity;
    this.#deckGrid.forEachNear(x, z, 0, (deck) => {
      const nearest = deck.line.nearest({ x, z });
      if (nearest.distance > deck.edge.halfWidth + DECK_EDGE_M) return;
      const past = metresPastEnd(deck, nearest, { x, z });
      const height = deckHeightAt(deck, nearest.s) + past * endSlope(deck, nearest.s);
      if (height > currentY + STEP_UP_M) return;
      if (past === 0) paved = Math.max(paved, height);
      else pastEnd = Math.max(pastEnd, height);
    });
    const isOnDeck = paved > -Infinity && (land - paved < BURIED_M || land - currentY > currentY - paved);
    const best = isOnDeck ? paved : land;
    return pastEnd > best + LEAST_DROP_M ? pastEnd : best;
  }

  roofAt(x: number, z: number, above: number): Roof | undefined {
    let lowest: Roof | undefined;
    if (this.decks.length === 0) return lowest;
    this.#deckGrid.forEachNear(x, z, 0, (deck) => {
      const { s, distance, point } = deck.line.nearest({ x, z });
      if (distance > deck.edge.halfWidth + ROOF_EDGE_M) return;
      const height = deckHeightAt(deck, s);
      if (height > above && (!lowest || height < lowest.height)) lowest = { height, dirX: point.dirX, dirZ: point.dirZ };
    });
    return lowest;
  }

  deckBelow(x: number, z: number, land: number): number | undefined {
    let below: number | undefined;
    this.#deckGrid.forEachNear(x, z, 0, (deck) => {
      const { s, distance } = deck.line.nearest({ x, z });
      const height = distance < deck.edge.halfWidth + DECK_EDGE_M ? deckHeightAt(deck, s) : Infinity;
      if (height < land && height > (below ?? -Infinity)) below = height;
    });
    return below;
  }

  isWater(x: number, z: number, y: number, hasSea: boolean): boolean {
    return hasSea && y < this.terrain.seaLevel - 0.3 && this.terrain.at(x, z) < this.terrain.seaLevel - 0.3;
  }

  #insertDeck(deck: Deck): void {
    const { points } = deck.line;
    const reach = deck.edge.halfWidth + ROOF_EDGE_M;
    for (let i = 1; i < points.length; i++) {
      const box = boxOf([points[i - 1], points[i]]);
      this.#deckGrid.insert(deck, { minX: box.minX - reach, maxX: box.maxX + reach, minZ: box.minZ - reach, maxZ: box.maxZ + reach });
    }
  }
}

function metresPastEnd({ line }: Deck, { s, point }: Nearest, { x, z }: Point): number {
  if (s > 0 && s < line.length) return 0;
  const along = (x - point.x) * point.dirX + (z - point.z) * point.dirZ;
  return Math.abs(along) > PAST_END_M ? along : 0;
}

function endSlope({ heights, step }: Deck, s: number): number {
  const first = s > 0 ? heights.length - 2 : 0;
  return (heights[first + 1] - heights[first]) / step;
}
