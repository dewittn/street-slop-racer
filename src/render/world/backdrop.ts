import type { Material, Mesh } from "three";
import buildingSettings from "../../../config/buildings.json";
import type { Point } from "../../geo/projection";
import { createRandom, pick, rangeOf, type Random } from "../../geo/random";
import type { City } from "../../world/city";
import type { ChunkLayout } from "./chunk-layout";
import { primerOf, showing, type ChunkMaker, type MeshLook, type Show, type Step } from "./chunk-mesh";
import { linear, look, type Rgb } from "./look";
import { MeshBuilder, type Surface } from "./mesh-builder";
import { photoLayer } from "./surface/photo-files";
import { windowPattern } from "./surface/surface-material";

type Axes = { x: number; z: number };
type Site = { centre: Point; random: Random };
type Lot = { corners: Point[]; bottom: number; top: number; tint: Rgb; wall: Surface };

const { backdrop: style, buildings } = look;
const QUARTER_TURN = Math.PI / 2;
const BIN_COUNT = 90;
const SINK_M = 4;
const LOT_FILL = 0.86;
const EMPTY_SHARE = 0.08;
const EDGE_GAP_M = 14;
const SEEDS = 251;
const COLUMN_STRIDE = 7919;
const ROW_STRIDE = 104729;
const WINDOWS = ["marina", "apartment", "edwardian", "victorian"];

export class BackdropMaker implements ChunkMaker {
  readonly primers: readonly Mesh[];
  readonly #city: City;
  readonly #layout: ChunkLayout;
  readonly #axes: Axes;
  readonly #look: MeshLook;

  constructor(city: City, layout: ChunkLayout, material: Material) {
    this.#city = city;
    this.#layout = layout;
    this.#axes = dominantDirection(city);
    this.#look = { name: "backdrop", material, isSolid: true };
    this.primers = [primerOf(this.#look)];
  }

  stepsFor(key: number, show: Show): Step[] {
    if (this.#city.hasSurroundings) return [];
    const { minX, maxX, minZ, maxZ } = this.#layout.boxOf(key);
    if (Math.max(-minX, maxX, -minZ, maxZ) <= this.#city.half) return [];
    const builder = new MeshBuilder();
    const addLots = () => {
      for (const { centre, random } of this.#sitesIn(key)) addLot(builder, describeLot(this.#city, centre, this.#axes, random));
    };
    return [addLots, showing(show, builder, this.#look)];
  }

  *#sitesIn(key: number): Generator<Site> {
    const { x: cos, z: sin } = this.#axes;
    const { minX, maxX, minZ, maxZ } = this.#layout.boxOf(key);
    const corners = [minX, maxX].flatMap((x) => [minZ, maxZ].map((z) => ({ along: x * cos + z * sin, across: z * cos - x * sin })));
    const columns = lotsBetween(corners.map(({ along }) => along), style.lotM[0], style.blockLots[0]);
    const rows = lotsBetween(corners.map(({ across }) => across), style.lotM[1], style.blockLots[1]);
    for (const column of columns) {
      for (const row of rows) {
        const centre = { x: cos * column.at - sin * row.at, z: sin * column.at + cos * row.at };
        if (this.#layout.keyAt(centre) !== key || !isBuildable(this.#city, centre)) continue;
        const random = createRandom(look.seed + column.index * COLUMN_STRIDE + row.index * ROW_STRIDE);
        if (random() >= EMPTY_SHARE) yield { centre, random };
      }
    }
  }
}

function lotsBetween(reach: readonly number[], lotM: number, perBlock: number): { index: number; at: number }[] {
  const [low, high] = [Math.min(...reach), Math.max(...reach)];
  const pitch = lotM * perBlock + style.streetM;
  const lots: { index: number; at: number }[] = [];
  for (let block = Math.floor(low / pitch); block * pitch <= high; block++) {
    for (let i = 0; i < perBlock; i++) lots.push({ index: block * perBlock + i, at: block * pitch + i * lotM });
  }
  return lots;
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
    tint: linear(pick(style.tints, random)),
    wall: {
      photo: photoLayer(isTower ? "concrete" : "stucco"),
      pattern: windowPattern(isTower ? "grid" : pick(WINDOWS, random)),
      seed: Math.floor(random() * SEEDS),
    },
  };
}

function addLot(builder: MeshBuilder, { corners, bottom, top, tint, wall }: Lot): void {
  const low = (bottom - top) / buildingSettings.storeyM;
  builder.covered(wall).tinted(tint);
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const u = Math.max(1, Math.round(length / buildings.bayWidthM));
    builder.facing((b.z - a.z) / length, 0, -(b.x - a.x) / length);
    builder.quad(
      builder.vertex(b.x, bottom, b.z, 0, low),
      builder.vertex(a.x, bottom, a.z, u, low),
      builder.vertex(a.x, top, a.z, u, 0),
      builder.vertex(b.x, top, b.z, 0, 0),
    );
  });
  builder.covered({ photo: photoLayer(buildings.flatRoof) }).tinted(linear(buildings.roofTints[0])).facing(0, 1, 0);
  const [a, b, c, d] = corners.map(({ x, z }) => builder.vertex(x, top, z));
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
