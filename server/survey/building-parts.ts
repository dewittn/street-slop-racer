import type { OsmRelation, OsmWay, Tags } from "../../src/world/osm";

type BuildingElement = OsmWay | OsmRelation;
export type SurveyedBuilding = { element: BuildingElement; mapId?: number; key: string; partOf?: string; hasParts: boolean };

const LEAST_COVER = 0.6;
const PART = "building:part";
const INHERITED = ["building", "building:colour", "building:material", "building:levels"];

export function joinParts(outlines: readonly SurveyedBuilding[], parts: readonly SurveyedBuilding[]): SurveyedBuilding[] {
  const partsOf = Map.groupBy(parts, ({ partOf }) => partOf);
  return [...Map.groupBy(outlines, ({ key }) => key)].flatMap(([key, pieces]) => {
    const own = pieces.some(({ hasParts }) => hasParts) ? (partsOf.get(key) ?? []) : [];
    if (own.length === 0) return pieces;
    const [outline] = pieces;
    const joined = own.map((part, i) => ({ ...part, mapId: outline.mapId, element: { ...part.element, id: outline.element.id + i / own.length, tags: partTags(outline, part) } }));
    const onGround = own.filter(({ element }) => !(Number(element.tags?.min_height) > 0));
    return totalSize(onGround) >= LEAST_COVER * totalSize(pieces) ? joined : [...pieces.map((piece) => withoutTop(piece, own)), ...joined];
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

function totalSize(buildings: readonly SurveyedBuilding[]): number {
  return buildings.reduce((total, { element }) => total + sizeOf(element), 0);
}

function sizeOf(element: BuildingElement): number {
  const ring = element.type === "way" ? element.geometry : (element.members.find(({ role }) => role === "outer")?.geometry ?? []);
  let twice = 0;
  for (let i = 0; i < ring.length - 1; i++) twice += ring[i].lon * ring[i + 1].lat - ring[i + 1].lon * ring[i].lat;
  return Math.abs(twice);
}
