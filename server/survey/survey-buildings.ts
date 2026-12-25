import { boxOf, isInsideBox } from "../../src/geo/polygon";
import { Projection, type Area, type Point } from "../../src/geo/projection";
import { USE_TAG } from "../../src/world/building-kind";
import type { OsmElement } from "../../src/world/osm";
import { outlineOf, type SurveyedBuilding } from "./building-parts";
import type { BuildingUse } from "./building-uses";
import { Footprints } from "./footprints";

export function mergeBuildings(area: Area, marginM: number, mapped: readonly OsmElement[], surveyed: readonly SurveyedBuilding[]): OsmElement[] {
  const known = new Map<number, SurveyedBuilding[]>();
  for (const building of surveyed) {
    if (building.mapId !== undefined) known.set(building.mapId, [...(known.get(building.mapId) ?? []), building]);
  }
  const land = mapped.filter(({ tags }) => !tags?.building);
  const standing = mapped.filter(({ tags }) => tags?.building).flatMap((element) => withFacts(element, known.get(element.id)));
  const covered = new Footprints(area, standing);
  const mapIds = new Set(mapped.map(({ id }) => id));
  const projection = new Projection(area);
  const reach = area.size / 2 + marginM;
  const missing = surveyed.filter(({ element, mapId }) => {
    if (mapId !== undefined && mapIds.has(mapId)) return false;
    const middle = middleOf(outlineOf(element).map((point) => projection.toLocal(point)));
    return isInsideBox(middle, { minX: -reach, maxX: reach, minZ: -reach, maxZ: reach }) && !covered.at(middle);
  });
  return [...land, ...standing, ...missing.map(({ element }) => element)];
}

export function addUses(area: Area, elements: readonly OsmElement[], uses: readonly BuildingUse[]): OsmElement[] {
  const footprints = new Footprints(area, elements.filter(({ tags }) => tags?.building));
  const projection = new Projection(area);
  const useOf = new Map<OsmElement, string>();
  for (const { use, ...place } of uses) {
    for (const element of footprints.allAt(projection.toLocal(place))) useOf.set(element, use);
  }
  return elements.map((element) => {
    const use = useOf.get(element);
    return use ? { ...element, tags: { ...element.tags, [USE_TAG]: use } } : element;
  });
}

function withFacts(element: OsmElement, facts: readonly SurveyedBuilding[] | undefined): OsmElement[] {
  if (!facts || facts.length === 0) return [element];
  if (facts.length > 1) return facts.map((part) => part.element);
  const { building, ...own } = element.tags ?? {};
  const surveyed = facts[0].element.tags;
  return [{ ...element, tags: { ...surveyed, ...own, building: building === "yes" ? (surveyed?.building ?? "yes") : building } }];
}

function middleOf(ring: readonly Point[]): Point {
  const { minX, maxX, minZ, maxZ } = boxOf(ring);
  return { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
}
