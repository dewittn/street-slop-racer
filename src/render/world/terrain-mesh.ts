import { Mesh, type Material } from "three";
import { boxOf } from "../../geo/polygon";
import type { City } from "../../world/city";
import type { SurfaceKind } from "../../world/landscape";
import type { Terrain } from "../../world/terrain";
import { meshFrom } from "./chunk-field";
import { look, type Rgb } from "./look";
import { MeshBuilder } from "./mesh-builder";
import { layeredNoise } from "./noise";

type Share = readonly number[];
type Window = { firstRow: number; lastRow: number; firstColumn: number; lastColumn: number; step: number };

const { terrain: style } = look;
const SHORE_RISE_M = 1.4;
const YARD_NOISE_M = 21;
const TONE_NOISE_M = 60;
const YARD_EDGE = 0.16;
const KERB_CELLS = 2;
const AFTER_STREETS = 4;

export function buildTerrain(city: City, material: Material): Mesh[] {
  return new TerrainMesher(city).build(material);
}

class TerrainMesher {
  readonly #terrain: Terrain;
  readonly #half: number;
  readonly #kinds: (SurfaceKind | undefined)[];
  readonly #isBuilt: Uint8Array;

  constructor(city: City) {
    this.#terrain = city.ground.terrain;
    this.#half = city.half;
    this.#kinds = new Array<SurfaceKind | undefined>(this.#terrain.heights.length);
    for (const surface of city.landscape.surfaces) {
      this.#terrain.forEachVertexInside(surface, (index) => (this.#kinds[index] = surface.kind));
    }
    this.#isBuilt = this.#markBuiltGround(city);
  }

  build(material: Material): Mesh[] {
    const { cells, cellSize } = this.#terrain.shape;
    const span = Math.round(look.chunkM / cellSize);
    const meshes: Mesh[] = [];
    for (let row = 0; row < cells - 1; row += span) {
      for (let column = 0; column < cells - 1; column += span) {
        const lastRow = Math.min(cells - 1, row + span);
        const lastColumn = Math.min(cells - 1, column + span);
        const isFar = this.#isOutside(row, lastRow) || this.#isOutside(column, lastColumn);
        const builder = new MeshBuilder();
        this.#addWindow(builder, { firstRow: row, lastRow, firstColumn: column, lastColumn, step: isFar ? style.farStep : 1 });
        meshes.push(meshFrom(builder, "terrain", material, { receiveShadow: true, renderOrder: AFTER_STREETS }));
      }
    }
    meshes.push(this.#apron(material));
    return meshes;
  }

  #markBuiltGround({ buildings }: City): Uint8Array {
    const { cells, cellSize, half } = this.#terrain.shape;
    const marks = new Uint8Array(cells * cells);
    const slot = (value: number) => Math.min(cells - 1, Math.max(0, Math.round((value + half) / cellSize)));
    for (const { ring } of buildings) {
      const box = boxOf(ring);
      const [first, last] = [slot(box.minX - style.builtReachM), slot(box.maxX + style.builtReachM) + 1];
      for (let row = slot(box.minZ - style.builtReachM); row <= slot(box.maxZ + style.builtReachM); row++) {
        marks.fill(1, row * cells + first, row * cells + last);
      }
    }
    return marks;
  }

  #isOutside(first: number, last: number): boolean {
    return this.#coordinate(last) <= -this.#half || this.#coordinate(first) >= this.#half;
  }

  #coordinate(slot: number): number {
    return slot * this.#terrain.shape.cellSize - this.#terrain.shape.half;
  }

  #addWindow(builder: MeshBuilder, { firstRow, lastRow, firstColumn, lastColumn, step }: Window): void {
    const rows = steps(firstRow, lastRow, step);
    const columns = steps(firstColumn, lastColumn, step);
    const grid = rows.map((row) => columns.map((column) => this.#addVertex(builder, column, row, 0)));
    for (let r = 0; r < rows.length - 1; r++) {
      for (let c = 0; c < columns.length - 1; c++) {
        builder.quad(grid[r + 1][c], grid[r + 1][c + 1], grid[r][c + 1], grid[r][c]);
      }
    }
    if (step === 1) return;
    const last = rows.length - 1;
    const end = columns.length - 1;
    this.#addSkirt(builder, columns.map((column, c) => [grid[0][c], column, rows[0]]), true);
    this.#addSkirt(builder, columns.map((column, c) => [grid[last][c], column, rows[last]]), false);
    this.#addSkirt(builder, rows.map((row, r) => [grid[r][0], columns[0], row]), false);
    this.#addSkirt(builder, rows.map((row, r) => [grid[r][end], columns[end], row]), true);
  }

  #addSkirt(builder: MeshBuilder, edge: [vertex: number, column: number, row: number][], isForward: boolean): void {
    const lower = edge.map(([, column, row]) => this.#addVertex(builder, column, row, style.skirtM));
    for (let i = 0; i < edge.length - 1; i++) {
      const [a, b, c, d] = [edge[i][0], edge[i + 1][0], lower[i + 1], lower[i]];
      if (isForward) builder.quad(a, b, c, d);
      else builder.quad(b, a, d, c);
    }
  }

  #addVertex(builder: MeshBuilder, column: number, row: number, drop: number): number {
    const { cells } = this.#terrain.shape;
    const index = row * cells + column;
    const height = this.#terrain.heights[index];
    const [slopeX, slopeZ] = this.#slopeAt(column, row);
    const scale = 1 / Math.hypot(slopeX, 1, slopeZ);
    const x = this.#coordinate(column);
    const z = this.#coordinate(row);
    const { share, tone } = this.#landAt(index, x, z, Math.hypot(slopeX, slopeZ));
    builder.facing(-slopeX * scale, scale, -slopeZ * scale).tinted(tone).blended(share[0], share[1], share[2], share[3]);
    return builder.vertex(x, height - this.#roadDrop(index) - drop, z);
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
    const kind = this.#kinds[index];
    if (kind) return { share: land[kind], tone: kind === "wood" ? [tone * 0.7, tone * 0.76, tone * 0.7] : [tone, tone, tone] };
    const isOpen = this.#isBuilt[index] === 0 && Math.max(Math.abs(x), Math.abs(z)) < this.#half;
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

  #apron(material: Material): Mesh {
    const { cells } = this.#terrain.shape;
    const builder = new MeshBuilder();
    const slots = steps(0, cells - 1, style.apronStep);
    const last = cells - 1;
    const sides: [column: number, row: number][][] = [
      slots.map((slot) => [slot, 0]),
      slots.map((slot) => [last, slot]),
      slots.map((slot) => [last - slot, last]),
      slots.map((slot) => [0, last - slot]),
    ];
    for (const side of sides) this.#addApronSide(builder, side);
    return meshFrom(builder, "terrain-apron", material, { renderOrder: AFTER_STREETS });
  }

  #addApronSide(builder: MeshBuilder, side: [column: number, row: number][]): void {
    const reach = 1 + style.apronM / this.#terrain.shape.half;
    const pairs = side.map(([column, row]) => {
      const inner = this.#addVertex(builder, column, row, 0);
      const x = this.#coordinate(column) * reach;
      const z = this.#coordinate(row) * reach;
      const border = this.#terrain.heights[row * this.#terrain.shape.cells + column];
      const height = border < this.#terrain.seaLevel + style.lowlandM ? this.#terrain.seaLevel - style.skirtM : border;
      return [inner, builder.vertex(x, height, z)];
    });
    for (let i = 0; i < pairs.length - 1; i++) builder.quad(pairs[i][0], pairs[i + 1][0], pairs[i + 1][1], pairs[i][1]);
  }
}

function steps(first: number, last: number, step: number): number[] {
  const slots: number[] = [];
  for (let slot = first; slot < last; slot += step) slots.push(slot);
  slots.push(last);
  return slots;
}
