import settings from "../../config/road-grades.json";
import roads from "../../config/roads.json";
import type { Point } from "../geo/projection";
import { deckHeightAt, hasDeck, type Deck } from "./bridges";
import { DeckEnds } from "./deck-ends";
import type { RoadIndex } from "./road-index";
import { reachAt, widestReach, type RoadEdge } from "./road-network";
import type { Terrain } from "./terrain";

type Stretch<T> = { road: T; from: number; to: number };
type Beside = { decks: readonly Stretch<Deck>[]; streets: readonly Stretch<RoadEdge>[] };

const { pieces, shelfM, footSlope, steepening, besidePavement, reachM, leastM } = settings.slopes;
const { sidewalkWidthM: pavementM } = roads;
const ALONG_M = 4;
const ACROSS_M = 2.5;
const BELOW_ROAD_M = 0.1;
const ABOVE_PAVEMENT_M = 0.3;
const WELL_INSIDE_M = 0.7;
const SEARCH_M = 16;
const NEXT_CELLS = [-1, 0, 1];

export class RoadSlopes {
  readonly #decks: ReadonlyMap<number, Deck>;
  readonly #ends: DeckEnds;
  readonly #roads: RoadIndex;
  readonly #terrain: Terrain;

  constructor(decks: readonly Deck[], roads: RoadIndex, terrain: Terrain) {
    this.#decks = new Map(decks.map((deck) => [deck.edge.id, deck]));
    this.#ends = new DeckEnds(decks);
    this.#roads = roads;
    this.#terrain = terrain;
  }

  lay(): void {
    const found = new Set<number>();
    for (const deck of this.#decks.values()) this.#findCellsAbove(deck, found);
    const cut = [...found].map((cell) => ({ cell, depths: this.#depthsIn(cell) }));
    for (const { cell, depths } of cut) if (depths.some((depth) => depth > 0)) this.#terrain.cuts.set(cell, depths);
  }

  #findCellsAbove(deck: Deck, found: Set<number>): void {
    const { line, edge } = deck;
    const furthest = widestReach(edge) + reachM;
    for (let s = 0; s <= line.length; s += ALONG_M) {
      const y = deckHeightAt(deck, s);
      const pose = line.at(s);
      for (let offset = -furthest; offset <= furthest; offset += ACROSS_M) {
        const point = { x: pose.x - pose.dirZ * offset, z: pose.z + pose.dirX * offset };
        const isAbove = this.#terrain.at(point.x, point.z) > besideRoad(y, Math.abs(offset) - reachAt(edge, s, offset)) + leastM;
        if (isAbove) this.#addCellsAround(point, found);
      }
    }
  }

  #addCellsAround({ x, z }: Point, found: Set<number>): void {
    const { cells, cellSize, half } = this.#terrain.shape;
    const [column, row] = [Math.floor((x + half) / cellSize), Math.floor((z + half) / cellSize)];
    for (const down of NEXT_CELLS) for (const across of NEXT_CELLS) found.add((row + down) * cells + column + across);
  }

  #depthsIn(cell: number): Float32Array {
    const { cells, cellSize, half } = this.#terrain.shape;
    const [left, top] = [(cell % cells) * cellSize - half, Math.floor(cell / cells) * cellSize - half];
    const beside = this.#roadsBeside({ x: left + cellSize / 2, z: top + cellSize / 2 });
    return Float32Array.from({ length: (pieces + 1) ** 2 }, (_, i) => {
      const [column, row] = [i % (pieces + 1), Math.floor(i / (pieces + 1))];
      return this.#depthAt({ x: left + (column * cellSize) / pieces, z: top + (row * cellSize) / pieces }, beside);
    });
  }

  #roadsBeside(centre: Point): Beside {
    const beside = { decks: [] as Stretch<Deck>[], streets: [] as Stretch<RoadEdge>[] };
    const cellReach = this.#terrain.shape.cellSize * Math.SQRT1_2;
    for (const { edge, s, distance } of this.#roads.hitsNear(centre, reachM * 3)) {
      if (distance > widestReach(edge) + pavementM + reachM + cellReach) continue;
      const deck = this.#decks.get(edge.id);
      const [from, to] = [s - SEARCH_M, s + SEARCH_M];
      if (deck) beside.decks.push({ road: deck, from, to });
      else if (!hasDeck(edge)) beside.streets.push({ road: edge, from, to });
    }
    return beside;
  }

  #depthAt(point: Point, { decks, streets }: Beside): number {
    const land = this.#terrain.at(point.x, point.z);
    const { slope, out } = this.#besideDecks(point, decks);
    if (land <= slope) return 0;
    const allowed = streets.reduce((highest, stretch) => Math.max(highest, this.#besideStreet(point, stretch, out)), slope);
    return Math.max(0, land - allowed);
  }

  #besideDecks(point: Point, decks: Beside["decks"]): { slope: number; out: number } {
    let [slope, out] = [Infinity, Infinity];
    for (const { road, from, to } of decks) {
      const nearest = road.line.nearest(point, from, to);
      const halfWidth = this.#ends.halfWidthAt(road, nearest, point);
      if (halfWidth === undefined || nearest.distance - halfWidth > reachM) continue;
      const height = besideRoad(deckHeightAt(road, nearest.s), nearest.distance - halfWidth);
      if (height < slope) [slope, out] = [height, nearest.distance - halfWidth];
    }
    return { slope, out };
  }

  #besideStreet(point: Point, { road, from, to }: Stretch<RoadEdge>, outOfDeck: number): number {
    const { s, side, distance, point: middle } = road.line.nearest(point, from, to);
    const out = Math.max(0, distance - reachAt(road, s, side) - (road.hasSidewalk ? pavementM : 0));
    if (out > 0 && outOfDeck < -WELL_INSIDE_M) return -Infinity;
    return this.#terrain.at(middle.x, middle.z) + ABOVE_PAVEMENT_M - out * besidePavement;
  }
}

function besideRoad(y: number, out: number): number {
  const metres = Math.max(0, out - shelfM);
  return y - BELOW_ROAD_M + metres * (footSlope + metres * steepening);
}
