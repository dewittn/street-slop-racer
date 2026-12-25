import settings from "../../config/buildings.json";
import { pick, type Random } from "../geo/random";
import type { District } from "./districts";
import type { Tags } from "./osm";

export type BuildingKind = keyof typeof settings.kinds;
export type BuildingShape = { footprint: number; height?: number; isDetached?: boolean };
export type BuildingLabel = { kind?: BuildingKind; district?: District; isHome?: boolean; hasShops?: boolean };
export type SizeClass = keyof (typeof settings.districts)["unknown"];

export const USE_TAG = "building:use";
export const SHOPS_TAG = "building:shops";
const SMALL_FOOTPRINT_M2 = 240;
const LOW_HEIGHT_M = 9;
const TALL_HEIGHT_M = 18;
const TOWER_HEIGHT_M = 38;

const tagKinds = settings.tagKinds as Record<string, BuildingKind>;
const tagDistricts = settings.tagDistricts as Record<string, District>;
const uses = settings.uses as Record<string, BuildingLabel>;
const kindSpecs = settings.kinds as Record<BuildingKind, { district?: string }>;

export function labelOf(tags: Tags): BuildingLabel {
  const known: BuildingLabel = uses[tags[USE_TAG]] ?? {};
  const isHome = settings.homeTags.includes(tags.building) || known.isHome;
  const isTagged = tags.building in tagKinds || tags.building in tagDistricts;
  const kind = tagKinds[tags.building] ?? (isTagged ? undefined : known.kind) ?? (tags.shop ? "shop" : undefined);
  const district = kind ? (kindSpecs[kind].district as District | undefined) : (tagDistricts[tags.building] ?? known.district ?? (isHome ? "homes" : undefined));
  return { kind, district, isHome, hasShops: known.hasShops || kind === "shop" || shopsIn(tags) };
}

function shopsIn(tags: Tags): boolean | undefined {
  if (tags.shop !== undefined) return true;
  return tags[SHOPS_TAG] === undefined ? undefined : tags[SHOPS_TAG] === "yes";
}

export function isShed({ footprint, height = 0 }: BuildingShape): boolean {
  return footprint < settings.shedM2 && height <= TOWER_HEIGHT_M;
}

export function looksLikeHome({ footprint, height = 0 }: BuildingShape): boolean {
  return footprint < SMALL_FOOTPRINT_M2 && height <= TALL_HEIGHT_M;
}

export function kindFor(label: BuildingLabel, district: District | undefined, shape: BuildingShape, random: Random): BuildingKind {
  const size = sizeOf(shape);
  if (label.isHome && size === "detached") return "house";
  if (label.kind && size !== "tower") return label.kind;
  if (isShed(shape)) return "shed";
  return pick(settings.districts[district ?? "unknown"][size], random) as BuildingKind;
}

export function sizeOf({ footprint, height = 0, isDetached = false }: BuildingShape): SizeClass {
  if (height > TOWER_HEIGHT_M) return "tower";
  if (isDetached) return "detached";
  if (footprint < SMALL_FOOTPRINT_M2) return height < LOW_HEIGHT_M ? "low" : "narrow";
  return height > TALL_HEIGHT_M ? "tall" : "wide";
}
