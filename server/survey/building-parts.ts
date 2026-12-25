import type { LatLon } from "../../src/geo/projection";
import type { OsmElement, OsmRelation, OsmWay, Tags } from "../../src/world/osm";

type BuildingElement = OsmWay | OsmRelation;
export type SurveyedBuilding = { element: BuildingElement; mapId?: number; key: string; partOf?: string; hasParts: boolean };

const LEAST_COVER = 0.6;
const PART = "building:part";
const INHERITED = ["building", "building:colour", "building:material", "building:levels"];

export function joinParts(outlines: readonly SurveyedBuilding[], parts: readonly SurveyedBuilding[]): SurveyedBuilding[] {
  const partsOf = new Map<string | undefined, SurveyedBuilding[]>();
  for (const part of parts) partsOf.set(part.partOf, [...(partsOf.get(part.partOf) ?? []), part]);
  return outlines.flatMap((outline) => {
    const own = outline.hasParts ? (partsOf.get(outline.key) ?? []) : [];
    if (own.length === 0) return [outline];
    const pieces = own.map((part, i) => ({ ...part, mapId: outline.mapId, element: { ...part.element, id: outline.element.id + i / own.length, tags: partTags(outline, part) } }));
    const onGround = own.filter(({ element }) => !(Number(element.tags?.min_height) > 0));
    const cover = onGround.reduce((total, { element }) => total + sizeOf(element), 0) / sizeOf(outline.element);
    return cover >= LEAST_COVER ? pieces : [withoutTop(outline, own), ...pieces];
  });
}

export function isPart(tags: Tags | undefined): boolean {
  return tags?.[PART] === "yes";
}

function partTags(outline: SurveyedBuilding, part: SurveyedBuilding): Tags {
  const shared = Object.entries(outline.element.tags ?? {}).filter(([key]) => INHERITED.includes(key));
  const { building, ...own } = part.element.tags ?? {};
  const isPlain = building === undefined || building === "yes";
  return { ...Object.fromEntries(shared), ...own, ...(isPlain ? {} : { building }), [PART]: "yes" };
}

function withoutTop(outline: SurveyedBuilding, parts: readonly SurveyedBuilding[]): SurveyedBuilding {
  const lowest = Math.min(...parts.map(({ element }) => Number(element.tags?.min_height) || Infinity));
  const height = Number(outline.element.tags?.height);
  if (!(lowest < height)) return outline;
  return { ...outline, element: { ...outline.element, tags: { ...outline.element.tags, height: String(lowest) } } };
}

export function outlineOf(element: OsmElement): LatLon[] {
  if (element.type === "node") return [];
  if (element.type === "way") return element.geometry;
  return element.members.find(({ role }) => role === "outer")?.geometry ?? [];
}

function sizeOf(element: BuildingElement): number {
  const ring = outlineOf(element);
  let twice = 0;
  for (let i = 0; i < ring.length - 1; i++) twice += ring[i].lon * ring[i + 1].lat - ring[i + 1].lon * ring[i].lat;
  return Math.abs(twice);
}
