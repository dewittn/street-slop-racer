import buildingSettings from "../../config/buildings.json";
import { boxOf, isInsideBox } from "../../src/geo/polygon";
import { Projection, type Area, type Point } from "../../src/geo/projection";
import { USE_TAG } from "../../src/world/building-kind";
import type { OsmElement, Tags } from "../../src/world/osm";
import { isPart, type SurveyedBuilding } from "./building-parts";
import type { BuildingUse } from "./building-uses";
import { Footprints, ringsOf } from "./footprints";

const TOTAL_SIZES = ["height", "building:levels"];
const OWN_TO_PARTS = /^(height|min_height|roof:.*|building:(min_)?levels?)$/;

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
    const middle = middleOf(ringsOf(element, projection).flat());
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

function withFacts(element: OsmElement, facts: readonly SurveyedBuilding[] = []): OsmElement[] {
  if (facts.length === 0 || buildingSettings.skippedTags.includes(element.tags?.building ?? "")) return [element];
  const parts = facts.filter((fact) => isPart(fact.element.tags));
  const outline = facts.find((fact) => !isPart(fact.element.tags));
  if (parts.length === 0) return [{ ...element, tags: joinedTags(element.tags, outline?.element.tags) }];
  const lowered = outline?.element.tags?.height;
  const base = outline && { ...element, tags: { ...joinedTags(element.tags, outline.element.tags), ...(lowered && { height: lowered }) } };
  return [...(base ? [base] : []), ...parts.map((part) => ({ ...part.element, tags: tagsOfPart(element.tags, part.element.tags) }))];
}

function joinedTags({ building = "yes", ...mapped }: Tags = {}, surveyed: Tags = {}): Tags {
  return { ...surveyed, ...mapped, building: building === "yes" ? (surveyed.building ?? "yes") : building };
}

function tagsOfPart(mapped: Tags = {}, part: Tags = {}): Tags {
  const isSized = TOTAL_SIZES.some((key) => part[key] !== undefined);
  const shared = Object.entries(mapped).filter(([key]) => !OWN_TO_PARTS.test(key) || (!isSized && TOTAL_SIZES.includes(key)));
  return { ...joinedTags(Object.fromEntries(shared), part), ...Object.fromEntries(Object.entries(part).filter(([key]) => key !== "building")) };
}

function middleOf(ring: readonly Point[]): Point {
  const { minX, maxX, minZ, maxZ } = boxOf(ring);
  return { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
}
