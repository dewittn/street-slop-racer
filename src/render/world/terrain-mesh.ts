import type { Material, Mesh } from "three";
import type { City } from "../../world/city";
import type { LandCover } from "../../world/land-cover";
import type { Terrain } from "../../world/terrain";
import type { ChunkLayout } from "./chunk-layout";
import { inBatches, meshFrom, primerOf, showing, type ChunkMaker, type MeshLook, type Show, type Step } from "./chunk-mesh";
import { LandCuts, put, type LandBuilders, type LandVertex } from "./land-cuts";
import { linear, look, type Rgb } from "./look";
import { MeshBuilder, type Surface } from "./mesh-builder";
import { photoLayer } from "./surface/photo-files";
import { layeredNoise } from "../../geo/noise";
import { SOLID_ORDER } from "../draw-order";

type Share = readonly number[];
type Materials = { ground: Material; solid: Material };
type LandRow = { vertices: LandVertex[]; added: number[]; columns: readonly number[]; row: number };

const { terrain: style } = look;
const CONCRETE: Surface = { photo: photoLayer("concrete") };
const SHORE_RISE_M = 1.4;
const DRY_M = 0.2;
const TONE_NOISE_M = 60;

export class TerrainMaker implements ChunkMaker {
  readonly primers: readonly Mesh[];
  readonly #cuts: LandCuts;
  readonly #terrain: Terrain;
  readonly #half: number;
  readonly #layout: ChunkLayout;
  readonly #cover: LandCover;
  readonly #slots: readonly number[];
  readonly #look: MeshLook;
  readonly #wallLook: MeshLook;

  constructor(city: City, layout: ChunkLayout, { ground, solid }: Materials) {
    this.#cuts = new LandCuts(city.ground);
    this.#terrain = city.ground.terrain;
    this.#half = city.half;
    this.#layout = layout;
    this.#cover = city.cover;
    this.#slots = this.#chooseSlots();
    this.#look = { name: "terrain", material: ground, receiveShadow: true, renderOrder: SOLID_ORDER.terrain, isSolid: true };
    this.#wallLook = { name: "land-walls", material: solid, castShadow: true, receiveShadow: true, isSolid: true };
    this.primers = [primerOf(this.#look), primerOf(this.#wallLook)];
  }

  stepsFor(key: number, show: Show): Step[] {
    const { minX, maxX, minZ, maxZ } = this.#layout.boxOf(key);
    const columns = this.#slotsBetween(minX, maxX);
    const builders = { land: new MeshBuilder(), walls: new MeshBuilder() };
    builders.walls.covered(CONCRETE).shaded(1).tinted(linear(look.bridges.concrete));
    let previous: LandRow | undefined;
    const addRow = (row: number) => {
      const vertices = columns.map((column) => this.#vertexAt(column, row));
      const next = { vertices, added: vertices.map((vertex) => put(builders.land, vertex)), columns, row };
      if (previous) this.#joinRows(builders, previous, next);
      previous = next;
    };
    return [
      ...inBatches(this.#slotsBetween(minZ, maxZ), style.rowsPerStep, addRow),
      showing(show, builders.land, this.#look),
      showing(show, builders.walls, this.#wallLook),
    ];
  }

  apron(): Mesh {
    const last = this.#terrain.shape.cells - 1;
    const backwards = this.#slots.toReversed();
    const builder = new MeshBuilder();
    const sides: [column: number, row: number][][] = [
      this.#slots.map((slot) => [slot, 0]),
      this.#slots.map((slot) => [last, slot]),
      backwards.map((slot) => [slot, last]),
      backwards.map((slot) => [0, slot]),
    ];
    for (const side of sides) this.#addApronSide(builder, side);
    return meshFrom(builder, "terrain-apron", this.#look.material, { renderOrder: SOLID_ORDER.terrain });
  }

  #chooseSlots(): number[] {
    const borders = new Set(this.#layout.borders.map((border) => this.#slotAt(border)));
    const reach = this.#half + this.#terrain.shape.cellSize;
    const isNeeded = (slot: number) =>
      Math.abs(this.#coordinate(slot)) <= reach || slot % style.farStep === 0 || borders.has(slot);
    return Array.from({ length: this.#terrain.shape.cells }, (_, slot) => slot).filter(isNeeded);
  }

  #slotsBetween(from: number, to: number): number[] {
    const [first, last] = [this.#slotAt(from), this.#slotAt(to)];
    return this.#slots.filter((slot) => slot >= first && slot <= last);
  }

  #slotAt(coordinate: number): number {
    return Math.round((coordinate + this.#terrain.shape.half) / this.#terrain.shape.cellSize);
  }

  #coordinate(slot: number): number {
    return slot * this.#terrain.shape.cellSize - this.#terrain.shape.half;
  }

  #joinRows(builders: LandBuilders, near: LandRow, far: LandRow): void {
    for (let i = 0; i < near.columns.length - 1; i++) {
      const isNearDeck = this.#cover.isNearDeck(near.row * this.#terrain.shape.cells + near.columns[i]);
      if (isNearDeck && this.#cuts.open(builders, [near.vertices[i], near.vertices[i + 1], far.vertices[i], far.vertices[i + 1]])) continue;
      builders.land.quad(far.added[i], far.added[i + 1], near.added[i + 1], near.added[i]);
    }
  }

  #vertexAt(column: number, row: number): LandVertex {
    const index = row * this.#terrain.shape.cells + column;
    const [slopeX, slopeZ] = this.#slopeAt(column, row);
    const scale = 1 / Math.hypot(slopeX, 1, slopeZ);
    const x = this.#coordinate(column);
    const z = this.#coordinate(row);
    const { share, tone } = this.#landAt(index, x, z, Math.hypot(slopeX, slopeZ));
    return { x, y: this.#drawnHeight(index), z, normal: [-slopeX * scale, scale, -slopeZ * scale], share, tone };
  }

  #slopeAt(column: number, row: number): [number, number] {
    const { cells, cellSize } = this.#terrain.shape;
    const { heights } = this.#terrain;
    const left = Math.max(0, column - 1);
    const right = Math.min(cells - 1, column + 1);
    const above = Math.max(0, row - 1);
    const below = Math.min(cells - 1, row + 1);
    return [
      (heights[row * cells + right] - heights[row * cells + left]) / ((right - left) * cellSize),
      (heights[below * cells + column] - heights[above * cells + column]) / ((below - above) * cellSize),
    ];
  }

  #landAt(index: number, x: number, z: number, slope: number): { share: Share; tone: Rgb } {
    const { heights, seaLevel } = this.#terrain;
    const { land } = style;
    const tone = 0.86 + layeredNoise(x / TONE_NOISE_M + 40, z / TONE_NOISE_M + 40, 3) * 0.28;
    if (heights[index] < seaLevel + SHORE_RISE_M) return { share: land.shore, tone: [tone * 0.8, tone * 0.8, tone * 0.8] };
    const kind = this.#cover.kindAt(index);
    const bare = kind ? this.#cover.bareShareAt(index) : 0;
    if (kind) return { share: mixed(land[kind], land.bare, bare), tone: kind === "wood" ? [tone * 0.7, tone * 0.76, tone * 0.7] : [tone, tone, tone] };
    const yard = this.#cover.greenShareAt({ x, z });
    const steepness = Math.min(1, Math.max(0, (slope - style.steepSlope * 0.6) / (style.steepSlope * 0.4)));
    return { share: mixed(mixed(land.urban, land.yard, yard), land.hillside, steepness), tone: [tone, tone, tone] };
  }

  #drawnHeight(index: number): number {
    const height = this.#terrain.heights[index];
    return Math.max(height - this.#roadDrop(index), Math.min(height, this.#terrain.seaLevel + DRY_M));
  }

  #roadDrop(index: number): number {
    const bed = this.#terrain.roadBed[index];
    if (bed === 0 && !this.#terrain.isByRoad(index)) return 0;
    const bend = Math.max(0, this.#bendAt(index) - style.freeBendM) * style.bendDropShare;
    return (bed > 0 ? bed : style.vergeDropM) + Math.min(style.maxBendDropM, bend);
  }

  #bendAt(index: number): number {
    const { heights, shape } = this.#terrain;
    const centre = heights[index] * 2;
    const across = Math.abs(heights[index - 1] + heights[index + 1] - centre);
    const down = Math.abs(heights[index - shape.cells] + heights[index + shape.cells] - centre);
    return Math.max(across, down) || 0;
  }

  #addApronSide(builder: MeshBuilder, side: [column: number, row: number][]): void {
    const { heights, seaLevel, shape } = this.#terrain;
    const reach = 1 + style.apronM / shape.half;
    const pairs = side.map(([column, row]) => {
      const inner = put(builder, this.#vertexAt(column, row));
      const border = heights[row * shape.cells + column];
      const height = border < seaLevel + style.lowlandM ? seaLevel - style.apronDropM : border;
      return [inner, builder.vertex(this.#coordinate(column) * reach, height, this.#coordinate(row) * reach)];
    });
    for (let i = 0; i < pairs.length - 1; i++) builder.quad(pairs[i][0], pairs[i + 1][0], pairs[i + 1][1], pairs[i][1]);
  }
}

function mixed(from: Share, to: Share, share: number): Share {
  return share === 0 ? from : from.map((part, i) => part + (to[i] - part) * share);
}
