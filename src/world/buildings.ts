import settings from "../../config/buildings.json";
import { centerOf, signedArea, type Polygon } from "../geo/polygon";
import { Projection, type Area, type Point } from "../geo/projection";
import { createRandom, pick, rangeOf, type Random } from "../geo/random";
import { parseCount, parseMetres, polygonsOf, type OsmData, type OsmRelation, type OsmWay, type Tags } from "./osm";

export type BuildingKind = keyof typeof settings.kinds;

export type Building = Polygon & {
  id: number;
  kind: BuildingKind;
  center: Point;
  height: number;
  raisedBy: number;
  tint: string;
  hasPitchedRoof: boolean;
};

const HEX_COLOUR = /^#[0-9a-f]{6}$/i;
const SMALL_FOOTPRINT_M2 = 240;
const LOW_HEIGHT_M = 9;
const TOWER_HEIGHT_M = 38;
const MIN_FOOTPRINT_M2 = 6;
const PITCHED_ROOF_MAX_HEIGHT_M = 11;

export function buildBuildings(data: OsmData, area: Area): Building[] {
  const projection = new Projection(area);
  return data.elements.flatMap((element) => {
    if (element.type === "node" || !isStanding(element.tags)) return [];
    return polygonsOf(element, projection)
      .filter(({ ring }) => Math.abs(signedArea(ring)) >= MIN_FOOTPRINT_M2)
      .map((polygon) => describeBuilding(polygon, element));
  });
}

function isStanding(tags: Tags | undefined): tags is Tags {
  if (!tags?.building || settings.skippedTags.includes(tags.building)) return false;
  return tags.location !== "underground" && !(Number(tags.layer) < 0);
}

function describeBuilding(polygon: Polygon, element: OsmWay | OsmRelation): Building {
  const tags = element.tags ?? {};
  const random = createRandom(element.id);
  const footprint = Math.abs(signedArea(polygon.ring));
  const measured = measuredHeight(tags);
  const kind = kindFor(tags, footprint, measured, random);
  const spec = settings.kinds[kind];
  const guessed = Math.round(rangeOf(spec.levels, random)) * settings.storeyM + random() * 0.8;
  const height = Math.min(settings.maxHeightM, Math.max(2.4, measured ?? guessed));
  const mappedTint = tags["building:colour"];
  return {
    ...polygon,
    id: element.id,
    kind,
    center: centerOf(polygon.ring),
    height,
    raisedBy: Math.min(height - 1, parseMetres(tags.min_height) ?? 0),
    tint: mappedTint && HEX_COLOUR.test(mappedTint) ? mappedTint : pick(spec.tints, random),
    hasPitchedRoof: canHavePitchedRoof(kind, polygon, height, tags),
  };
}

function measuredHeight(tags: Tags): number | undefined {
  const height = parseMetres(tags.height);
  if (height) return height;
  const levels = parseCount(tags["building:levels"]);
  return levels ? levels * settings.storeyM + 0.6 : undefined;
}

function kindFor(tags: Tags, footprint: number, height: number | undefined, random: Random): BuildingKind {
  const tagKinds: Record<string, string> = settings.tagKinds;
  if (height && height > TOWER_HEIGHT_M) return random() < 0.6 ? "tower" : "commercial";
  const tagged = tagKinds[tags.building];
  if (tagged) return tagged as BuildingKind;
  if (tags.shop) return "shop";
  if (footprint < 30) return "shed";
  if (footprint < SMALL_FOOTPRINT_M2 && (height ?? 0) < LOW_HEIGHT_M) return "house";
  if (footprint < SMALL_FOOTPRINT_M2) return "rowhouse";
  if (random() < 0.3) return "brick";
  return (height ?? 0) > 18 ? "commercial" : "apartments";
}

function canHavePitchedRoof(kind: BuildingKind, polygon: Polygon, height: number, tags: Tags): boolean {
  if (tags["roof:shape"] === "flat" || polygon.holes.length > 0) return false;
  if (polygon.ring.length !== 4 || height > PITCHED_ROOF_MAX_HEIGHT_M) return false;
  return settings.kinds[kind].canHavePitchedRoof;
}
