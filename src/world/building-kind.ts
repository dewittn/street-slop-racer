import settings from "../../config/buildings.json";
import { pick, type Random } from "../geo/random";
import type { District } from "./districts";
import type { Tags } from "./osm";

export type BuildingKind = keyof typeof settings.kinds;
export type BuildingShape = { footprint: number; height?: number };
export type BuildingLabel = { kind?: BuildingKind; district?: District };

type SizeClass = keyof (typeof settings.districts)["unknown"];

const SHED_M2 = 30;
const SMALL_FOOTPRINT_M2 = 240;
const LOW_HEIGHT_M = 9;
const TALL_HEIGHT_M = 18;
const TOWER_HEIGHT_M = 38;

const tagKinds = settings.tagKinds as Record<string, BuildingKind>;
const tagDistricts = settings.tagDistricts as Record<string, District>;
const kindSpecs = settings.kinds as Record<BuildingKind, { district?: string }>;

export function labelOf(tags: Tags): BuildingLabel {
  const kind = tagKinds[tags.building] ?? (tags.shop ? "shop" : undefined);
  const district = kind ? (kindSpecs[kind].district as District | undefined) : tagDistricts[tags.building];
  return { kind, district };
}

export function isShed({ footprint, height = 0 }: BuildingShape): boolean {
  return footprint < SHED_M2 && height <= TOWER_HEIGHT_M;
}

export function looksLikeHome({ footprint, height = 0 }: BuildingShape): boolean {
  return footprint < SMALL_FOOTPRINT_M2 && height <= TALL_HEIGHT_M;
}

export function kindFor(label: BuildingLabel, district: District | undefined, shape: BuildingShape, random: Random): BuildingKind {
  const size = sizeOf(shape);
  if (label.kind && size !== "tower") return label.kind;
  if (isShed(shape)) return "shed";
  return pick(settings.districts[district ?? "unknown"][size], random) as BuildingKind;
}

function sizeOf({ footprint, height = 0 }: BuildingShape): SizeClass {
  if (height > TOWER_HEIGHT_M) return "tower";
  if (footprint < SMALL_FOOTPRINT_M2) return height < LOW_HEIGHT_M ? "low" : "narrow";
  return height > TALL_HEIGHT_M ? "tall" : "wide";
}
