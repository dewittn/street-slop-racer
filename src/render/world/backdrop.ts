import type { Material, Mesh } from "three";
import buildingSettings from "../../../config/buildings.json";
import type { Point } from "../../geo/projection";
import { createRandom, pick, rangeOf, type Random } from "../../geo/random";
import type { City } from "../../world/city";
import { meshFrom } from "./chunk-field";
import { enliven, linear, look, type Rgb } from "./look";
import { MeshBuilder } from "./mesh-builder";
import type { TileSet } from "./tile-set";
import { CELLS_PER_SIDE } from "./window-tiles";

type Axes = { x: number; z: number };
type Lot = { corners: Point[]; bottom: number; top: number; tint: Rgb; windows: string };

const { backdrop: style, buildings } = look;
const QUARTER_TURN = Math.PI / 2;
const BIN_COUNT = 90;
const SINK_M = 4;
const LOT_FILL = 0.86;
const EMPTY_SHARE = 0.08;
const EDGE_GAP_M = 14;
const ROOF_TILE_M = 7;
const WINDOWS = ["marina", "apartment", "edwardian", "victorian"];

export function buildBackdrop(city: City, material: Material, tiles: TileSet): Mesh[] {
  const builders = Array.from({ length: 4 }, () => new MeshBuilder());
  const random = createRandom(look.seed);
  const axes = dominantDirection(city);
  const [lotLong, lotDeep] = style.lotM;
  const [lotsLong, lotsDeep] = style.blockLots;
  const reach = Math.min(style.reachM, city.ground.terrain.shape.half) * Math.SQRT2;
  for (let column = Math.floor(-reach / lotLong); column < reach / lotLong; column++) {
    for (let row = Math.floor(-reach / lotDeep); row < reach / lotDeep; row++) {
      const along = column * lotLong + Math.floor(column / lotsLong) * style.streetM;
      const across = row * lotDeep + Math.floor(row / lotsDeep) * style.streetM;
      const centre = { x: axes.x * along - axes.z * across, z: axes.z * along + axes.x * across };
      const roll = random();
      if (roll < EMPTY_SHARE || !isBuildable(city, centre)) continue;
      const quarter = (centre.x > 0 ? 1 : 0) + (centre.z > 0 ? 2 : 0);
      addLot(builders[quarter], describeLot(city, centre, axes, random), tiles);
    }
  }
  return builders.filter((builder) => !builder.isEmpty).map((builder) => meshFrom(builder, "backdrop", material));
}

function isBuildable(city: City, { x, z }: Point): boolean {
  const { terrain } = city.ground;
  const outward = Math.max(Math.abs(x), Math.abs(z));
  if (outward < city.half + EDGE_GAP_M || outward > terrain.shape.half - EDGE_GAP_M) return false;
  return terrain.at(x, z) > terrain.seaLevel + style.shoreM;
}

function describeLot(city: City, centre: Point, axes: Axes, random: Random): Lot {
  const { terrain } = city.ground;
  const [halfLong, halfDeep] = style.lotM.map((size) => (size / 2) * LOT_FILL * (0.85 + random() * 0.3));
  const corner = (along: number, across: number) => ({
    x: centre.x + axes.x * along * halfLong - axes.z * across * halfDeep,
    z: centre.z + axes.z * along * halfLong + axes.x * across * halfDeep,
  });
  const corners = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
  const isTower = random() < style.towerShare;
  const levels = Math.round(rangeOf(isTower ? style.towerLevels : style.levels, random));
  const floor = terrain.at(centre.x, centre.z);
  return {
    corners,
    bottom: Math.min(...corners.map(({ x, z }) => terrain.at(x, z))) - SINK_M,
    top: floor + levels * buildingSettings.storeyM,
    tint: enliven(linear(pick(style.tints, random)), style.tintSaturation),
    windows: isTower ? "grid" : pick(WINDOWS, random),
  };
}

function addLot(builder: MeshBuilder, { corners, bottom, top, tint, windows }: Lot, tiles: TileSet): void {
  const cell = 1 / CELLS_PER_SIDE;
  const low = ((bottom - top) / buildingSettings.storeyM) * cell;
  builder.onLayer(tiles.layerOf(windows)).tinted(tint);
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const u = Math.max(1, Math.round(length / buildings.bayWidthM)) * cell;
    builder.facing((b.z - a.z) / length, 0, -(b.x - a.x) / length);
    builder.quad(
      builder.vertex(b.x, bottom, b.z, 0, low),
      builder.vertex(a.x, bottom, a.z, u, low),
      builder.vertex(a.x, top, a.z, u, 0),
      builder.vertex(b.x, top, b.z, 0, 0),
    );
  });
  builder.onLayer(tiles.layerOf("roof")).tinted(linear(buildings.roofTints[0])).facing(0, 1, 0);
  const [a, b, c, d] = corners.map(({ x, z }) => builder.vertex(x, top, z, x / ROOF_TILE_M, z / ROOF_TILE_M));
  builder.quad(d, c, b, a);
}

function dominantDirection({ network }: City): Axes {
  const weights = new Float64Array(BIN_COUNT);
  for (const { line } of network.edges) {
    const { dirX, dirZ } = line.at(line.length / 2);
    const angle = (Math.atan2(dirZ, dirX) + Math.PI * 2) % QUARTER_TURN;
    weights[Math.min(BIN_COUNT - 1, Math.floor((angle / QUARTER_TURN) * BIN_COUNT))] += line.length;
  }
  const angle = ((weights.indexOf(Math.max(...weights)) + 0.5) / BIN_COUNT) * QUARTER_TURN;
  return { x: Math.cos(angle), z: Math.sin(angle) };
}
