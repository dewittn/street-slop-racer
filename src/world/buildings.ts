import settings from "../../config/buildings.json";
import { centerOf, signedArea, type Polygon } from "../geo/polygon";
import { Projection, type Area, type Point } from "../geo/projection";
import { createRandom, pick, rangeOf } from "../geo/random";
import { Attachment } from "./attachment";
import { isShed, kindFor, labelOf, looksLikeHome, type BuildingKind, type BuildingLabel } from "./building-kind";
import { finish, inSteps, type Steps } from "../steps";
import { Neighbours, ZoneMap, type District, type Lot } from "./districts";
import { KnownHeights } from "./known-heights";
import { parseCount, parseMetres, polygonsOf, type OsmData, type OsmRelation, type OsmWay, type Tags } from "./osm";

export type Building = Polygon & {
  id: number;
  kind: BuildingKind;
  district?: District;
  center: Point;
  height: number;
  raisedBy: number;
  tint: string;
  hasPitchedRoof: boolean;
  roofShape?: string;
  isDetached: boolean;
  isUpper: boolean;
  hasShops?: boolean;
};

type Draft = {
  element: OsmWay | OsmRelation;
  tags: Tags;
  polygon: Polygon;
  center: Point;
  footprint: number;
  height?: number;
  isDetached: boolean;
  label: BuildingLabel;
  district?: District;
};

const HEX_COLOUR = /^#[0-9a-f]{6}$/i;
const MIN_FOOTPRINT_M2 = 6;
const PITCHED_SHAPES = ["gabled", "hipped", "half-hipped", "pyramidal", "gambrel", "cross_gabled", "saltbox"];
const MOST_CORNERS = 28;
const PER_STEP = 2000;

export function buildBuildings(data: OsmData, area: Area): Building[] {
  return finish(buildingSteps(data, area));
}

export function* buildingSteps(data: OsmData, area: Area): Steps<Building[]> {
  const projection = new Projection(area);
  const zones = new ZoneMap(data, projection);
  const drafts = data.elements.flatMap((element) => {
    if (element.type === "node" || !isStanding(element.tags)) return [];
    return polygonsOf(element, projection).flatMap((polygon) => draftBuilding(polygon, element, zones));
  });
  yield;
  const attachment = new Attachment(drafts);
  yield* inSteps(drafts, PER_STEP, (draft) => (draft.isDetached = attachment.isDetached(draft)));
  const neighbours = new Neighbours(drafts.filter((draft) => !isShed(draft)).map(toLot));
  const heights = new KnownHeights(drafts);
  return yield* inSteps(drafts, PER_STEP, (draft) => describeBuilding(draft, draft.district ?? neighbours.around(draft.center), heights));
}

function draftBuilding(polygon: Polygon, element: OsmWay | OsmRelation, zones: ZoneMap): Draft[] {
  const tags = element.tags ?? {};
  const footprint = Math.abs(signedArea(polygon.ring));
  if (footprint < MIN_FOOTPRINT_M2) return [];
  const center = centerOf(polygon.ring);
  const label = labelOf(tags);
  return [{ element, tags, polygon, center, footprint, height: measuredHeight(tags), isDetached: false, label, district: label.district ?? zones.at(center) }];
}

function toLot(draft: Draft): Lot {
  return { center: draft.center, district: draft.district ?? (looksLikeHome(draft) ? "homes" : undefined) };
}

function isStanding(tags: Tags | undefined): tags is Tags {
  if (!tags?.building || settings.skippedTags.includes(tags.building)) return false;
  return tags.location !== "underground" && !(Number(tags.layer) < 0);
}

function describeBuilding(draft: Draft, district: District | undefined, heights: KnownHeights): Building {
  const { element, tags, polygon, center, label, isDetached } = draft;
  const random = createRandom(element.id);
  const measured = draft.height ?? heights.around(draft);
  const kind = kindFor(label, district, { ...draft, height: measured }, random);
  const spec = settings.kinds[kind];
  const guessed = Math.round(rangeOf(spec.levels, random)) * settings.storeyM + random() * 0.8;
  const height = Math.min(settings.maxHeightM, Math.max(2.4, measured ?? guessed));
  const mappedTint = tags["building:colour"];
  return {
    ...polygon,
    id: element.id,
    kind,
    district,
    center,
    height,
    raisedBy: Math.min(height - 1, parseMetres(tags.min_height) ?? 0),
    tint: mappedTint && HEX_COLOUR.test(mappedTint) ? mappedTint : pick(spec.tints, random),
    hasPitchedRoof: canHavePitchedRoof(kind, draft, height),
    roofShape: tags["roof:shape"],
    isDetached,
    isUpper: tags["building:part"] === "yes" && (parseMetres(tags.min_height) ?? 0) > 0,
    hasShops: label.hasShops,
  };
}

function measuredHeight(tags: Tags): number | undefined {
  const height = parseMetres(tags.height);
  if (height) return height;
  const levels = parseCount(tags["building:levels"]);
  return levels ? levels * settings.storeyM + 0.6 : undefined;
}

function canHavePitchedRoof(kind: BuildingKind, { polygon, tags }: Draft, height: number): boolean {
  const shape = tags["roof:shape"];
  if (shape === "flat" || polygon.holes.length > 0 || polygon.ring.length > MOST_CORNERS) return false;
  if (PITCHED_SHAPES.includes(shape)) return true;
  if (kind !== "church" && height > settings.pitchedRoofMaxM) return false;
  return settings.kinds[kind].canHavePitchedRoof;
}
