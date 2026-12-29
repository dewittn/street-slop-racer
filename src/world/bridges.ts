import settings from "../../config/bridges.json";
import type { Polyline } from "../geo/polyline";
import { DeckHeights } from "./deck-heights";
import type { RoadIndex } from "./road-index";
import { reachAt, type RoadEdge, type RoadNetwork } from "./road-network";
import { RoadSlopes } from "./road-slopes";
import type { SurfaceContacts } from "./surface-contacts";
import type { Grades, Terrain } from "./terrain";

export type Deck = { edge: RoadEdge; line: Polyline; heights: number[]; step: number; isSolid: boolean[] };

const DECK_STEP_M = 3;
const BESIDE_STEP_M = 20;
const { slabM, solidBelowM, barriers } = settings;

export function hasDeck({ isBridge, isHighway }: RoadEdge): boolean {
  return isBridge || isHighway;
}

type Site = { network: RoadNetwork; roads: RoadIndex; contacts: SurfaceContacts; terrain: Terrain; grades: Grades; lowest: number };

export function buildDecks({ roads, ...plan }: Site): Deck[] {
  const { network, contacts, terrain } = plan;
  const edges = network.edges.filter(hasDeck);
  const heights = new DeckHeights({ ...plan, edges });
  const decks = edges.map((edge) => buildDeck(edge, heights.along(edge.id)));
  const toStreet = terrain.metresToKerb(streetsBeside(decks, roads));
  for (const deck of decks) terrain.cutBelow(deck.line, (s) => Math.max(reachAt(deck.edge, s, -1), reachAt(deck.edge, s, 1)), (s) => deckHeightAt(deck, s), toStreet);
  new RoadSlopes(decks, roads, terrain).lay();
  const byId = new Map(decks.map((deck) => [deck.edge.id, deck]));
  for (const deck of decks) deck.isSolid = deck.heights.map((height, i) => isSolidUnder(deck, height, i, { contacts, terrain, byId }));
  return decks;
}

function streetsBeside(decks: readonly Deck[], roads: RoadIndex): Set<RoadEdge> {
  const beside = decks.flatMap(({ line, edge }) => line.resampled(BESIDE_STEP_M).flatMap((pose) => [...roads.edgesNear(pose, edge.halfWidth + BESIDE_STEP_M)]));
  return new Set(beside.filter((edge) => !hasDeck(edge)));
}

export function deckHeightAt(deck: Deck, s: number): number {
  const position = Math.min(deck.heights.length - 1, Math.max(0, s / deck.step));
  const index = Math.min(deck.heights.length - 2, Math.floor(position));
  return deck.heights[index] + (deck.heights[index + 1] - deck.heights[index]) * (position - index);
}

function buildDeck(edge: RoadEdge, coarse: readonly number[]): Deck {
  const { line } = edge;
  const poses = line.resampled(DECK_STEP_M);
  const step = line.length / (poses.length - 1);
  const heights = poses.map((_, i) => curveThrough(coarse, (i / (poses.length - 1)) * (coarse.length - 1)));
  return { edge, line, heights, step, isSolid: [] };
}

type Below = { contacts: SurfaceContacts; terrain: Terrain; byId: ReadonlyMap<number, Deck> };

function isSolidUnder({ edge, line, step }: Deck, height: number, i: number, { contacts, terrain, byId }: Below): boolean {
  const s = i * step;
  const { x, z } = line.at(s);
  if (height - slabM - terrain.at(x, z) >= solidBelowM) return false;
  const sampled = contacts.of(edge.id);
  if (!sampled) return true;
  const slot = Math.floor(s / sampled.step);
  return !sampled.contacts.slice(slot, slot + 2).flat().some((contact) => {
    const below = byId.get(contact.edge.id);
    const road = contact.edge.line.at(contact.s);
    return height - (below ? deckHeightAt(below, contact.s) : terrain.at(road.x, road.z)) >= barriers.sameLevelM;
  });
}

function curveThrough(values: readonly number[], position: number): number {
  const last = values.length - 1;
  const index = Math.min(last - 1, Math.floor(position));
  const t = position - index;
  const [b, c] = [values[index], values[index + 1]];
  const a = index > 0 ? values[index - 1] : 2 * b - c;
  const d = index + 2 <= last ? values[index + 2] : 2 * c - b;
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}
