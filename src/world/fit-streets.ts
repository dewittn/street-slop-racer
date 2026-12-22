import settings from "../../config/buildings.json";
import { BuildingIndex } from "./building-index";
import { deckHeightAt, type Deck } from "./bridges";
import type { Building } from "./buildings";
import type { PlacedBuilding } from "./city";
import { junctionRadius, type RoadEdge, type RoadNetwork } from "./road-network";

const SAMPLE_M = 4;
const MIN_HALF_WIDTH_M = 2.6;
const WALL_GAP_M = 0.4;
const MIN_ARCH_HEIGHT_M = 9;
const DECK_THICKNESS_M = 0.5;
const MIN_DECK_CLEARANCE_M = 4;

export function openPassages(buildings: Building[], network: RoadNetwork): Building[] {
  const index = new BuildingIndex(buildings);
  const straddling = new Set<Building>();
  for (const edge of network.edges) {
    if (edge.isBridge) continue;
    for (const pose of edge.line.resampled(SAMPLE_M)) {
      const building = index.at(pose);
      if (building) straddling.add(building);
    }
  }
  return buildings.flatMap((building) => {
    if (!straddling.has(building)) return [building];
    if (building.height < MIN_ARCH_HEIGHT_M) return [];
    return [{ ...building, raisedBy: Math.max(building.raisedBy, settings.passageClearanceM) }];
  });
}

export function clearDecks(buildings: PlacedBuilding[], decks: readonly Deck[]): PlacedBuilding[] {
  const index = new BuildingIndex(buildings);
  const blocking = new Set(decks.flatMap((deck) => buildingsAcross(deck, index)));
  return buildings.filter((building) => !blocking.has(building));
}

function buildingsAcross(deck: Deck, index: BuildingIndex<PlacedBuilding>): PlacedBuilding[] {
  const { halfWidth } = deck.edge;
  const steps = Math.floor(deck.line.length / SAMPLE_M);
  return Array.from({ length: steps + 1 }, (_, i) => i * SAMPLE_M).flatMap((s) => {
    const height = deckHeightAt(deck, s);
    const found = [-halfWidth, 0, halfWidth].flatMap((side) => index.allAt(deck.line.offsetAt(s, side)));
    return found.filter(({ baseY, topY }) => baseY < height + MIN_DECK_CLEARANCE_M && topY > height - DECK_THICKNESS_M);
  });
}

export function narrowRoads(network: RoadNetwork, buildings: readonly Building[]): RoadNetwork {
  const index = new BuildingIndex(buildings);
  const edges = network.edges.map((edge) => ({ ...edge, halfWidth: fittedHalfWidth(edge, network, index) }));
  return { ...network, edges };
}

function fittedHalfWidth(edge: RoadEdge, network: RoadNetwork, index: BuildingIndex<Building>): number {
  if (edge.isBridge) return edge.halfWidth;
  const start = junctionRadius(network, edge.from);
  const end = edge.line.length - junctionRadius(network, edge.to);
  let clear = edge.halfWidth;
  for (let s = start; s <= end; s += SAMPLE_M) {
    const gap = index.gapFrom(edge.line.at(s), edge.halfWidth + WALL_GAP_M, ({ raisedBy }) => raisedBy > 0);
    clear = Math.min(clear, gap - WALL_GAP_M);
  }
  return Math.max(MIN_HALF_WIDTH_M, clear);
}
