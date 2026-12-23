import { boxOf } from "../geo/polygon";
import { SpatialGrid } from "../geo/spatial-grid";
import { deckHeightAt, type Deck } from "./bridges";
import type { Terrain } from "./terrain";

const GRID_CELL_M = 25;
const STEP_UP_M = 1.4;
const DECK_EDGE_M = 0.4;
const ROOF_EDGE_M = 1.4;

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
    let best = this.terrain.at(x, z);
    if (this.decks.length === 0) return best;
    this.#deckGrid.forEachNear(x, z, 0, (deck) => {
      const { s, distance } = deck.line.nearest({ x, z });
      if (distance > deck.edge.halfWidth + DECK_EDGE_M) return;
      const height = deckHeightAt(deck, s);
      if (height > best && height <= currentY + STEP_UP_M) best = height;
    });
    return best;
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

  isWater(x: number, z: number, y: number, hasSea: boolean): boolean {
    return hasSea && y < this.terrain.seaLevel - 0.3 && this.terrain.at(x, z) < this.terrain.seaLevel - 0.3;
  }

  #insertDeck(deck: Deck): void {
    const box = boxOf(deck.line.points);
    const reach = deck.edge.halfWidth + ROOF_EDGE_M;
    this.#deckGrid.insert(deck, {
      minX: box.minX - reach,
      maxX: box.maxX + reach,
      minZ: box.minZ - reach,
      maxZ: box.maxZ + reach,
    });
  }
}
