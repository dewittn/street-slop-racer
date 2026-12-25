import { boxOf, crossingsAt, type Box, type Polygon } from "../geo/polygon";
import type { Polyline } from "../geo/polyline";
import { FineCuts } from "./fine-cuts";
import type { Surface } from "./landscape";
import type { RoadEdge, RoadNetwork } from "./road-network";

export type GridShape = { cells: number; cellSize: number; half: number };
export type Grades = { heightOn(edge: RoadEdge, s: number): number | undefined };

const BLUR_PASSES = 2;
const BLUR_KERNEL = [0.06, 0.24, 0.4, 0.24, 0.06];
const ROAD_SAMPLE_M = 2.5;
const ROAD_HEIGHT_SPREAD_M = 4;
const ROAD_FLAT_MARGIN_M = 2.8;
const ROAD_BLEND_M = 7;
const HIGHWAY_SHARE = 0.03;
const ROAD_BED_DEPTH_M = 0.35;
const CUT_MARGIN_M = 1.5;
const CUT_DEPTH_M = 0.1;
const MOST_BULGE_M = 0.1;
export const BANK_M = 1;
const WATER_BED_DEPTH_M = 1.6;
const DEEPEST_SEA_M = -4;
const QUAY_HEIGHT_M = 0.8;

export class Terrain {
  readonly shape: GridShape;
  readonly heights: Float32Array;
  readonly roadBed: Float32Array;
  readonly seaLevel: number;
  readonly cuts: FineCuts;

  constructor(shape: GridShape, elevations: Float32Array) {
    if (elevations.length !== shape.cells ** 2) throw new Error("the elevation grid does not match its header");
    this.shape = shape;
    this.roadBed = new Float32Array(elevations.length);
    this.cuts = new FineCuts(elevations.length);
    const base = elevations[Math.floor(elevations.length / 2)];
    this.seaLevel = -base;
    this.heights = blur(
      elevations.map((height) => Math.max(DEEPEST_SEA_M, height) - base),
      shape.cells,
    );
  }

  at(x: number, z: number): number {
    const { cells, cellSize, half } = this.shape;
    const column = clamp((x + half) / cellSize, 1, cells - 2.001);
    const row = clamp((z + half) / cellSize, 1, cells - 2.001);
    const left = Math.floor(column);
    const top = Math.floor(row);
    const tx = column - left;
    const rows = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const start = (top - 1 + i) * cells + left - 1;
      const { heights } = this;
      rows[i] = catmullRom(heights[start], heights[start + 1], heights[start + 2], heights[start + 3], tx);
    }
    const height = catmullRom(rows[0], rows[1], rows[2], rows[3], row - top);
    const cell = top * cells + left;
    return this.cuts.has(cell) ? height - this.cuts.depthAt(cell, tx, row - top) : height;
  }

  isShapedAt(x: number, z: number): boolean {
    return this.cuts.has(this.#cellAt(x, z).cell);
  }

  depthAt(x: number, z: number): number {
    const { cell, across, down } = this.#cellAt(x, z);
    return this.cuts.depthAt(cell, across, down);
  }

  #cellAt(x: number, z: number): { cell: number; across: number; down: number } {
    const { cells, cellSize, half } = this.shape;
    const [column, row] = [x, z].map((at) => clamp((at + half) / cellSize, 1, cells - 2.001));
    const [left, top] = [Math.floor(column), Math.floor(row)];
    return { cell: top * cells + left, across: column - left, down: row - top };
  }

  slotAt(coordinate: number): number {
    const { cells, cellSize, half } = this.shape;
    return clamp(Math.round((coordinate + half) / cellSize), 0, cells - 1);
  }

  indexAt(x: number, z: number): number {
    return this.slotAt(z) * this.shape.cells + this.slotAt(x);
  }

  isByRoad(index: number): boolean {
    for (let row = -1; row <= 1; row++) {
      for (let column = -1; column <= 1; column++) {
        if (this.roadBed[index + row * this.shape.cells + column] > 0) return true;
      }
    }
    return false;
  }

  lowestRoad(isCoastal: boolean): number {
    return isCoastal ? this.seaLevel + QUAY_HEIGHT_M : -Infinity;
  }

  flattenRoads(network: RoadNetwork, isCoastal = false, grades?: Grades): void {
    const lowest = this.lowestRoad(isCoastal);
    const weighted = new Float64Array(this.heights.length);
    const weights = new Float64Array(this.heights.length);
    const influence = new Float32Array(this.heights.length);
    for (const edge of network.edges) {
      if (edge.isBridge) continue;
      const flat = edge.halfWidth + (edge.hasSidewalk ? ROAD_FLAT_MARGIN_M : 0.5);
      const poses = edge.line.resampled(ROAD_SAMPLE_M);
      const share = edge.isHighway ? HIGHWAY_SHARE : 1;
      poses.forEach(({ x, z }, i) => {
        const height = Math.max(lowest, grades?.heightOn(edge, (i / (poses.length - 1)) * edge.line.length) ?? this.at(x, z));
        this.#forEachVertexWithin(x, z, flat + ROAD_BLEND_M, (index, gap) => {
          const weight = share * Math.exp(-(gap * gap) / (2 * ROAD_HEIGHT_SPREAD_M ** 2)) + 1e-9;
          weighted[index] += weight * height;
          weights[index] += weight;
          influence[index] = Math.max(influence[index], 1 - smoothstep(flat, flat + ROAD_BLEND_M, gap));
          if (gap < flat) this.roadBed[index] = ROAD_BED_DEPTH_M;
        });
      });
    }
    for (let i = 0; i < this.heights.length; i++) {
      if (weights[i] === 0) continue;
      this.heights[i] += (weighted[i] / weights[i] - this.heights[i]) * influence[i];
    }
  }

  metresToKerb(edges: Iterable<RoadEdge>): Float32Array {
    const metres = new Float32Array(this.heights.length).fill(Infinity);
    for (const { line, halfWidth } of edges) {
      for (const { x, z } of line.resampled(ROAD_SAMPLE_M)) {
        this.#forEachVertexWithin(x, z, halfWidth + ROAD_BLEND_M, (index, gap) => {
          metres[index] = Math.min(metres[index], gap - halfWidth);
        });
      }
    }
    return metres;
  }

  cutBelow(line: Polyline, halfWidth: number, heightAt: (s: number) => number, toStreet?: Float32Array): void {
    const poses = line.resampled(ROAD_SAMPLE_M);
    const flat = halfWidth + CUT_MARGIN_M;
    poses.forEach(({ x, z }, i) => {
      const height = heightAt((i / (poses.length - 1)) * line.length) - CUT_DEPTH_M;
      this.#forEachVertexWithin(x, z, flat + ROAD_BLEND_M, (index, gap) => {
        if (toStreet && toStreet[index] < ROAD_BLEND_M) return;
        this.heights[index] = Math.min(this.heights[index], height + Math.max(0, gap - flat));
      });
    });
  }

  sinkWater(surfaces: readonly Surface[]): Map<Surface, number> {
    const levels = new Map<Surface, number>();
    for (const surface of surfaces) {
      if (surface.kind !== "water") continue;
      levels.set(surface, Math.min(...surface.ring.map(({ x, z }) => this.at(x, z))));
    }
    for (const [surface, level] of levels) {
      this.forEachVertexInside(surface, (index) => {
        if (this.roadBed[index] === 0) this.heights[index] = Math.min(this.heights[index], level - WATER_BED_DEPTH_M);
      });
    }
    return levels;
  }

  forEachVertexInside(surface: Polygon, visit: (index: number) => void): void {
    let row = NaN;
    let outline: RowScan | undefined;
    let holes: RowScan[] = [];
    this.#forEachVertexInBox(boxOf(surface.ring), (index, x, z) => {
      if (z !== row) {
        row = z;
        outline = new RowScan(crossingsAt(z, surface.ring));
        holes = surface.holes.map((hole) => new RowScan(crossingsAt(z, hole)));
      }
      if (outline?.isInsideAt(x) && !holes.some((hole) => hole.isInsideAt(x))) visit(index);
    });
  }

  #forEachVertexWithin(x: number, z: number, radius: number, visit: (index: number, gap: number) => void): void {
    this.#forEachVertexInBox({ minX: x - radius, maxX: x + radius, minZ: z - radius, maxZ: z + radius }, (index, vx, vz) => {
      const squared = (vx - x) ** 2 + (vz - z) ** 2;
      if (squared <= radius ** 2) visit(index, Math.sqrt(squared));
    });
  }

  #forEachVertexInBox(box: Box, visit: (index: number, x: number, z: number) => void): void {
    const { cells, cellSize, half } = this.shape;
    const lastRow = Math.min(cells - 1, Math.floor((box.maxZ + half) / cellSize));
    const lastColumn = Math.min(cells - 1, Math.floor((box.maxX + half) / cellSize));
    for (let row = Math.max(0, Math.ceil((box.minZ + half) / cellSize)); row <= lastRow; row++) {
      for (let column = Math.max(0, Math.ceil((box.minX + half) / cellSize)); column <= lastColumn; column++) {
        visit(row * cells + column, column * cellSize - half, row * cellSize - half);
      }
    }
  }
}

class RowScan {
  readonly #crossings: readonly number[];
  #passed = 0;

  constructor(crossings: readonly number[]) {
    this.#crossings = crossings;
  }

  isInsideAt(x: number): boolean {
    while (this.#passed < this.#crossings.length && this.#crossings[this.#passed] <= x) this.#passed++;
    return this.#passed % 2 === 1;
  }
}

function blur(heights: Float32Array, cells: number): Float32Array {
  let current = heights;
  for (let pass = 0; pass < BLUR_PASSES; pass++) {
    current = blurAxis(blurAxis(current, cells, 1), cells, cells);
  }
  return current;
}

function blurAxis(heights: Float32Array, cells: number, stride: number): Float32Array {
  const reach = (BLUR_KERNEL.length - 1) / 2;
  const result = new Float32Array(heights.length);
  for (let index = 0; index < heights.length; index++) {
    const position = stride === 1 ? index % cells : Math.floor(index / cells);
    let total = 0;
    for (let k = -reach; k <= reach; k++) {
      const neighbour = clamp(position + k, 0, cells - 1) - position;
      total += heights[index + neighbour * stride] * BLUR_KERNEL[k + reach];
    }
    result[index] = total;
  }
  return result;
}

function catmullRom(a: number, b: number, c: number, d: number, t: number): number {
  const curved = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  return b < c ? clamp(curved, b - MOST_BULGE_M, c + MOST_BULGE_M) : clamp(curved, c - MOST_BULGE_M, b + MOST_BULGE_M);
}

function smoothstep(from: number, to: number, value: number): number {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
