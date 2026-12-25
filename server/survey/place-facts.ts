import settings from "../../config/places.json";
import { signedArea } from "../../src/geo/polygon";
import { Projection, type Area, type Point } from "../../src/geo/projection";
import { SHOPS_TAG, USE_TAG } from "../../src/world/building-kind";
import type { OsmElement } from "../../src/world/osm";
import { Footprints, ringsOf } from "./footprints";
import type { KnownPlace, PlaceGroup } from "./places";

type Tally = Partial<Record<PlaceGroup, number>>;

const { uses, wallReachM, leastPlaces } = settings;

export function addPlaces(area: Area, elements: readonly OsmElement[], places: readonly KnownPlace[]): OsmElement[] {
  if (places.length < leastPlaces) return [...elements];
  const projection = new Projection(area);
  const footprints = new Footprints(area, elements.filter(({ tags }) => tags?.building));
  const tallies = new Map<OsmElement, Tally>();
  for (const { group, ...place } of places) {
    const element = footprints.nearest(projection.toLocal(place), wallReachM);
    if (!element) continue;
    const tally = tallies.get(element) ?? {};
    tally[group] = (tally[group] ?? 0) + 1;
    tallies.set(element, tally);
  }
  return elements.map((element) => {
    if (!element.tags?.building) return element;
    const tally = tallies.get(element) ?? {};
    const use = element.tags[USE_TAG] ?? useFrom(tally, footprintOf(ringsOf(element, projection)));
    return { ...element, tags: { ...element.tags, [SHOPS_TAG]: tally.storefront ? "yes" : "no", ...(use && { [USE_TAG]: use }) } };
  });
}

function footprintOf(rings: readonly Point[][]): number {
  return rings.reduce((total, ring) => total + Math.abs(signedArea(ring)), 0);
}

function useFrom(tally: Tally, footprint: number): string | undefined {
  const total = Object.values(tally).reduce((sum, count) => sum + count, 0);
  return uses.find(({ group, least, share, leastM2 }) => {
    const count = tally[group as PlaceGroup] ?? 0;
    return count >= least && count / total >= share && footprint >= leastM2;
  })?.use;
}
