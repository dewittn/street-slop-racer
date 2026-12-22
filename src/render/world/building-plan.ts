import buildingSettings from "../../../config/buildings.json";
import { distance, projectOnSegment } from "../../geo/polyline";
import { signedArea } from "../../geo/polygon";
import type { Point } from "../../geo/projection";
import { createRandom, pick, type Random } from "../../geo/random";
import type { PlacedBuilding } from "../../world/city";
import { shopDesign } from "./ground-floor-tiles";
import { linear, look, type Rgb } from "./look";
import type { Surface } from "./mesh-builder";
import type { Region } from "./region";
import { photoLayer } from "./surface/photo-files";

type Facade = { photos: string[]; windows: string[]; bay: string; hasCornice: boolean; tints?: string[] };

export type BuildingPlan = {
  building: PlacedBuilding;
  rings: Point[][];
  footprint: number;
  random: Random;
  tint: Rgb;
  roofTint: Rgb;
  wall: Surface;
  seed: number;
  roof: string;
  windows: string;
  bay: string;
  hasCornice: boolean;
  storey: number;
  uOffset: number;
  eavesY: number;
  isRaised: boolean;
};

const { buildings: style, facades, groundFloors } = look;
const SEED_STRIDE = 2654435761;
const MIN_SIDE_M = 0.3;
const MAX_FLAT_ERROR_M = 0.07;
const HOME_KINDS = ["house", "rowhouse", "shed"];
const OFFICE_KINDS = ["commercial", "tower", "industrial"];
const PLAIN_ROOF_M = 0.5;
const SEEDS = 251;
const SHOP_FRONTS = new Set(groundFloors.shops.map((_, i) => shopDesign(i)));

export function planBuilding(building: PlacedBuilding, region: Region): BuildingPlan {
  const random = createRandom(Math.imul(building.id, SEED_STRIDE));
  const facade = facadeOf(building, region);
  const seed = Math.floor(random() * SEEDS);
  const height = building.topY - building.floorY;
  const ring = oriented(simplified(building.ring), 1);
  const rise = building.hasPitchedRoof && ring.length === 4 ? gableRise(ring) : 0;
  const eavesY = Math.max(building.topY - rise, building.floorY + 2.2);
  const wallHeight = eavesY - building.floorY - (rise > 0 ? 0 : Math.min(PLAIN_ROOF_M, height * 0.1));
  return {
    building,
    rings: [ring, ...building.holes.map((hole) => oriented(simplified(hole), -1)).filter((hole) => hole.length > 2)],
    footprint: Math.abs(signedArea(ring)),
    random,
    tint: linear(facade.tints ? pick(facade.tints, random) : building.tint),
    roofTint: linear(pick(rise > 0 ? region.pitchedRoof.tints : style.roofTints, random)),
    roof: rise > 0 ? region.pitchedRoof.photo : style.flatRoof,
    wall: { photo: photoLayer(pick(facade.photos, random)), seed },
    seed,
    windows: pick(facade.windows, random),
    bay: height > buildingSettings.storeyM * 1.6 ? facade.bay : "",
    hasCornice: facade.hasCornice && rise === 0 && height > buildingSettings.storeyM,
    storey: wallHeight / Math.max(1, Math.round(wallHeight / buildingSettings.storeyM)),
    uOffset: Math.floor(random() * 2),
    eavesY,
    isRaised: building.raisedBy > 0,
  };
}

export function groundDesignsFor({ building, random }: BuildingPlan, columns: number, streetRank: number): string[] {
  const isShop = building.kind === "shop" || building.district === "retail" || (streetRank >= style.shopRank && random() < style.shopShare);
  if (isShop) {
    const first = Math.floor(random() * groundFloors.shops.length);
    return Array.from({ length: columns }, (_, i) => shopDesign(first + i));
  }
  if (OFFICE_KINDS.includes(building.kind)) return officeCells(columns);
  const patterns = groundFloors.homePatterns;
  const pattern = HOME_KINDS.includes(building.kind) || columns < 3 ? patterns[Math.min(columns, patterns.length) - 1] : groundFloors.homes;
  const shift = Math.floor(random() * pattern.length);
  return Array.from({ length: columns }, (_, i) => pattern[(i + shift) % pattern.length]);
}

export function isShopFront(design: string): boolean {
  return SHOP_FRONTS.has(design);
}

function facadeOf({ kind }: PlacedBuilding, region: Region): Facade {
  const usual = buildingSettings.kinds[kind].facade;
  const facade = (facades as Record<string, Facade>)[region.facades[usual] ?? usual];
  if (!facade) throw new Error(`There is no facade for the building kind "${kind}".`);
  return facade;
}

function officeCells(columns: number): string[] {
  const middle = Math.floor(columns / 2);
  return Array.from({ length: columns }, (_, i) => {
    if (i === middle) return "lobby";
    if (columns > 4 && i === 0) return "arcade";
    if (columns > 5 && i === columns - 1) return "loading";
    return "office-window";
  });
}

function gableRise(ring: readonly Point[]): number {
  const width = Math.min(distance(ring[0], ring[1]), distance(ring[1], ring[2]));
  return Math.min(style.gable.maxRiseM, width * style.gable.riseShare);
}

function oriented(ring: Point[], sign: number): Point[] {
  return Math.sign(signedArea(ring)) === sign ? ring : ring.reverse();
}

function simplified(ring: readonly Point[]): Point[] {
  const kept: Point[] = [];
  ring.forEach((point, i) => {
    const previous = kept[kept.length - 1] ?? ring[ring.length - 1];
    const next = ring[(i + 1) % ring.length];
    if (kept.length > 0 && distance(previous, point) < MIN_SIDE_M) return;
    if (Math.sqrt(projectOnSegment(point, previous, next).distanceSquared) < MAX_FLAT_ERROR_M) return;
    kept.push(point);
  });
  return kept.length > 2 ? kept : [...ring];
}
