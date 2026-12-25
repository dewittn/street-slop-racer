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
import { riseOf } from "./pitched-roof";
import { roofParts, type RoofPart } from "./roof-parts";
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
  doorBand: number;
  groundFloor: GroundFloors;
  pitch: Region["pitchedRoof"];
  roofParts: readonly RoofPart[];
  isHipped: boolean;
  insetM: number;
};
type GroundFloors = { small: string[][]; big: string[] };

const { buildings: style, facades, groundFloors } = look;
const SEED_STRIDE = 2654435761;
const MIN_SIDE_M = 0.3;
const MAX_FLAT_ERROR_M = 0.07;
const HOME_KINDS = ["house", "rowhouse", "shed"];
const NEVER_SHOPS = ["church", "civic", "parking", "shed"];
const OFFICE_KINDS = ["commercial", "tower", "industrial"];
const PLAIN_ROOF_M = 0.5;
const LEAST_WALL_SHARE = 0.55;
const HIPPED_SHAPES = ["hipped", "half-hipped", "pyramidal"];
const PITCHED_SHAPES = [...HIPPED_SHAPES, "gabled", "gambrel", "cross_gabled", "saltbox"];
const LEAST_MANSARD_DEPTH = 3;
const SEEDS = 251;
const SHOP_FRONTS = new Set(groundFloors.shops.map((_, i) => shopDesign(i)));

export function planBuilding(building: PlacedBuilding, region: Region): BuildingPlan {
  const random = createRandom(Math.imul(building.id, SEED_STRIDE));
  const facade = facadeOf(building, region);
  const seed = Math.floor(random() * SEEDS);
  const height = building.topY - building.floorY;
  const ring = oriented(simplified(building.ring), 1);
  const { pitchedRoof: pitch, mansard } = region;
  const parts = isPitched(building, pitch) ? (roofParts(ring) ?? []) : [];
  const hasMansard = parts.length === 0 && fitsMansard(building, ring, height, mansard);
  const rise = parts.length > 0 ? Math.min(riseOf(parts[0], pitch), height * (1 - LEAST_WALL_SHARE)) : hasMansard ? mansard.riseM : 0;
  const eavesY = Math.max(building.topY - rise, building.floorY + 2.2);
  const wallHeight = eavesY - building.floorY - (rise > 0 ? 0 : Math.min(PLAIN_ROOF_M, height * 0.1));
  const storey = wallHeight / Math.max(1, Math.round(wallHeight / buildingSettings.storeyM));
  return {
    building,
    rings: [ring, ...building.holes.map((hole) => oriented(simplified(hole), -1)).filter((hole) => hole.length > 2)],
    footprint: Math.abs(signedArea(ring)),
    random,
    tint: linear(facade.tints ? pick(facade.tints, random) : building.tint),
    roofTint: linear(pick(rise > 0 ? pitch.tints : style.roofTints, random)),
    roof: rise > 0 ? pitch.photo : style.flatRoof,
    wall: { photo: photoLayer(pick(facade.photos, random)), seed },
    seed,
    windows: pick(facade.windows, random),
    bay: height > buildingSettings.storeyM * 1.6 ? facade.bay : "",
    hasCornice: facade.hasCornice && parts.length === 0 && height > buildingSettings.storeyM,
    storey,
    uOffset: Math.floor(random() * 2),
    eavesY,
    isRaised: building.raisedBy > 0,
    doorBand: Math.min(style.doorBandM, storey),
    groundFloor: (groundFloors.homes as Record<string, GroundFloors>)[region.groundFloor],
    pitch,
    roofParts: parts,
    isHipped: HIPPED_SHAPES.includes(building.roofShape ?? "") || (building.roofShape === undefined && random() < pitch.hipShare),
    insetM: hasMansard ? mansard.insetM : 0,
  };
}

export function groundDesignsFor({ building, random, groundFloor }: BuildingPlan, columns: number, streetRank: number): string[] {
  const isLikelyShop = building.kind !== "house" && (building.district === "retail" || (streetRank >= style.shopRank && random() < style.shopShare));
  const isShop = building.hasShops ?? (isLikelyShop && !NEVER_SHOPS.includes(building.kind));
  if (isShop) {
    const first = Math.floor(random() * groundFloors.shops.length);
    return Array.from({ length: columns }, (_, i) => shopDesign(first + i));
  }
  if (OFFICE_KINDS.includes(building.kind)) return officeCells(columns);
  if (building.kind === "church" || building.kind === "civic") return Array.from({ length: columns }, (_, i) => (i === Math.floor(columns / 2) ? "lobby" : "office-window"));
  if (building.kind === "parking") return Array.from({ length: columns }, () => "arcade");
  const patterns = groundFloor.small;
  const pattern = HOME_KINDS.includes(building.kind) || columns < 3 ? patterns[Math.min(columns, patterns.length) - 1] : groundFloor.big;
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

function isPitched({ id, hasPitchedRoof, isDetached, roofShape, kind }: PlacedBuilding, { coversRows, share = 1 }: Region["pitchedRoof"]): boolean {
  if (!hasPitchedRoof) return false;
  if (kind === "church" || PITCHED_SHAPES.includes(roofShape ?? "")) return true;
  return (isDetached || coversRows || kind === "shed") && createRandom(id)() < share;
}

function fitsMansard({ kind, roofShape, raisedBy }: PlacedBuilding, ring: readonly Point[], height: number, mansard: Region["mansard"]): mansard is NonNullable<Region["mansard"]> {
  if (!mansard || roofShape === "flat" || raisedBy > 0 || !mansard.kinds.includes(kind)) return false;
  const around = ring.reduce((total, point, i) => total + distance(point, ring[(i + 1) % ring.length]), 0);
  const depth = (Math.abs(signedArea(ring)) * 2) / around;
  return height >= mansard.heightM[0] && height <= mansard.heightM[1] && depth > LEAST_MANSARD_DEPTH;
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
