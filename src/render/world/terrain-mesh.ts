import type { Material, Mesh } from "three";
import type { City } from "../../world/city";
import type { Terrain } from "../../world/terrain";
import type { ChunkLayout } from "./chunk-layout";
import { inBatches, meshFrom, primerOf, showing, type ChunkMaker, type MeshLook, type Show, type Step } from "./chunk-mesh";
import { GroundCover } from "./ground-cover";
import { look, type Rgb } from "./look";
import { MeshBuilder } from "./mesh-builder";
import { layeredNoise } from "./noise";

type Share = readonly number[];

const { terrain: style } = look;
const SHORE_RISE_M = 1.4;
const YARD_NOISE_M = 21;
const TONE_NOISE_M = 60;
const YARD_EDGE = 0.16;
const KERB_CELLS = 2;
const AFTER_STREETS = 4;

export class TerrainMaker implements ChunkMaker {
  readonly primers: readonly Mesh[];
  readonly #terrain: Terrain;
  readonly #half: number;
  readonly #layout: ChunkLayout;
  readonly #cover: GroundCover;
  readonly #slots: readonly number[];
  readonly #look: MeshLook;

  constructor(city: City, layout: ChunkLayout, material: Material) {
    this.#terrain = city.ground.terrain;
    this.#half = city.half;
    this.#layout = layout;
    this.#cover = new GroundCover(city);
    this.#slots = this.#chooseSlots();
    this.#look = { name: "terrain", material, receiveShadow: true, renderOrder: AFTER_STREETS };
    this.primers = [primerOf(this.#look)];
  }

  stepsFor(key: number, show: Show): Step[] {
    const { minX, maxX, minZ, maxZ } = this.#layout.boxOf(key);
    const columns = this.#slotsBetween(minX, maxX);
    const builder = new MeshBuilder();
    let previous: number[] | undefined;
    const addRow = (row: number) => {
      const vertices = columns.map((column) => this.#addVertex(builder, column, row));
      if (previous) joinRows(builder, previous, vertices);
      previous = vertices;
    };
    return [...inBatches(this.#slotsBetween(minZ, maxZ), style.rowsPerStep, addRow), showing(show, builder, this.#look)];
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
    return meshFrom(builder, "terrain-apron", this.#look.material, { renderOrder: AFTER_STREETS });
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

  #addVertex(builder: MeshBuilder, column: number, row: number): number {
    const index = row * this.#terrain.shape.cells + column;
    const [slopeX, slopeZ] = this.#slopeAt(column, row);
    const scale = 1 / Math.hypot(slopeX, 1, slopeZ);
    const x = this.#coordinate(column);
    const z = this.#coordinate(row);
    const { share, tone } = this.#landAt(index, x, z, Math.hypot(slopeX, slopeZ));
    builder.facing(-slopeX * scale, scale, -slopeZ * scale).tinted(tone).blended(share[0], share[1], share[2], share[3]);
    return builder.vertex(x, this.#terrain.heights[index] - this.#roadDrop(index), z);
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
    if (kind) return { share: land[kind], tone: kind === "wood" ? [tone * 0.7, tone * 0.76, tone * 0.7] : [tone, tone, tone] };
    const isOpen = !this.#cover.isBuiltAt(index) && Math.max(Math.abs(x), Math.abs(z)) < this.#half;
    const yardShare = isOpen ? style.openYardShare : style.yardShare;
    const isPaved = !isOpen && this.#isNearRoad(index, KERB_CELLS);
    const wildness = (yardShare - layeredNoise(x / YARD_NOISE_M + 90, z / YARD_NOISE_M + 90, 2)) / YARD_EDGE;
    const yard = isPaved ? 0 : Math.min(1, Math.max(0, wildness + 0.5));
    const steepness = Math.min(1, Math.max(0, (slope - style.steepSlope * 0.6) / (style.steepSlope * 0.4)));
    const base = land.urban.map((part, i) => part + (land.yard[i] - part) * yard);
    return { share: base.map((part, i) => part + (land.hillside[i] - part) * steepness), tone: [tone, tone, tone] };
  }

  #roadDrop(index: number): number {
    const bed = this.#terrain.roadBed[index];
    if (bed === 0 && !this.#isNearRoad(index, 1)) return 0;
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

  #isNearRoad(index: number, reach: number): boolean {
    const { roadBed, shape } = this.#terrain;
    for (let row = -reach; row <= reach; row++) {
      for (let column = -reach; column <= reach; column++) {
        if (roadBed[index + row * shape.cells + column] > 0) return true;
      }
    }
    return false;
  }

  #addApronSide(builder: MeshBuilder, side: [column: number, row: number][]): void {
    const { heights, seaLevel, shape } = this.#terrain;
    const reach = 1 + style.apronM / shape.half;
    const pairs = side.map(([column, row]) => {
      const inner = this.#addVertex(builder, column, row);
      const border = heights[row * shape.cells + column];
      const height = border < seaLevel + style.lowlandM ? seaLevel - style.apronDropM : border;
      return [inner, builder.vertex(this.#coordinate(column) * reach, height, this.#coordinate(row) * reach)];
    });
    for (let i = 0; i < pairs.length - 1; i++) builder.quad(pairs[i][0], pairs[i + 1][0], pairs[i + 1][1], pairs[i][1]);
  }
}

function joinRows(builder: MeshBuilder, near: readonly number[], far: readonly number[]): void {
  for (let i = 0; i < near.length - 1; i++) builder.quad(far[i], far[i + 1], near[i + 1], near[i]);
}
