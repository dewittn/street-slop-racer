import type { Polygon } from "../geo/polygon";
import type { Polyline } from "../geo/polyline";
import { finish, inSteps, type Steps } from "../steps";
import { FineCuts } from "./fine-cuts";
import { forEachPointInBox, forEachPointInside, type GridShape } from "./grid-points";
import type { Surface } from "./landscape";
import type { RoadEdge, RoadNetwork } from "./road-network";

export type TerrainData = { shape: GridShape; elevations: Float32Array; base: number; isFine: boolean; isSurveyed: boolean };
export type Grades = { heightOn(edge: RoadEdge, s: number): number | undefined };

const ROAD_SAMPLE_M = 2.5;
const ROAD_HEIGHT_SPREAD_M = 4;
const ROAD_CALM_REACH_M = 18;
const ROADS_PER_STEP = 1000;
const STEEPEST_STREET = 0.4;
const STEP_BESIDE_STREET_M = 0.5;
const ROAD_FLAT_MARGIN_M = 2.8;
const ROAD_BLEND_M = 7;
const HIGHWAY_SHARE = 0.03;
const ROAD_BED_DEPTH_M = 0.35;
const CUT_MARGIN_M = 1.5;
const CUT_DEPTH_M = 0.1;
const MOST_BULGE_M = 0.1;
export const BANK_M = 1;
const WATER_BED_DEPTH_M = 1.6;
const QUAY_HEIGHT_M = 0.8;

export class Terrain {
  readonly shape: GridShape;
  readonly heights: Float32Array;
  readonly roadBed: Float32Array;
  readonly seaLevel: number;
  readonly cuts: FineCuts;
  readonly #isFine: boolean;

  constructor({ shape, elevations, base, isFine }: Omit<TerrainData, "isSurveyed">) {
    if (elevations.length !== shape.cells ** 2) throw new Error("the elevation grid does not match its header");
    this.shape = shape;
    this.roadBed = new Float32Array(elevations.length);
    this.cuts = new FineCuts(elevations.length);
    this.seaLevel = -base;
    this.heights = elevations.map((height) => height - base);
    this.#isFine = isFine;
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

  roadLevelAt(x: number, z: number): number {
    if (!this.#isFine) return this.at(x, z);
    const here = this.at(x, z);
    let [lift, weights] = [0, 0];
    this.#forEachVertexWithin(x, z, ROAD_CALM_REACH_M, (index, gap) => {
      const rise = this.heights[index] - here;
      if (Math.abs(rise) > gap * STEEPEST_STREET + STEP_BESIDE_STREET_M) return;
      const weight = (1 - (gap / ROAD_CALM_REACH_M) ** 2) ** 2;
      lift += weight * rise;
      weights += weight;
    });
    return weights > 0 ? here + lift / weights : here;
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
    finish(this.roadSteps(network, isCoastal, grades));
  }

  *roadSteps(network: RoadNetwork, isCoastal: boolean, grades?: Grades): Steps<void> {
    const lowest = this.lowestRoad(isCoastal);
    const weighted = new Float64Array(this.heights.length);
    const weights = new Float64Array(this.heights.length);
    const influence = new Float32Array(this.heights.length);
    yield* inSteps(network.edges, ROADS_PER_STEP, (edge) => {
      if (edge.isBridge) return;
      const flat = edge.halfWidth + (edge.hasSidewalk ? ROAD_FLAT_MARGIN_M : 0.5);
      const poses = edge.line.resampled(ROAD_SAMPLE_M);
      const share = edge.isHighway ? HIGHWAY_SHARE : 1;
      poses.forEach(({ x, z }, i) => {
        const height = Math.max(lowest, grades?.heightOn(edge, (i / (poses.length - 1)) * edge.line.length) ?? this.roadLevelAt(x, z));
        this.#forEachVertexWithin(x, z, flat + ROAD_BLEND_M, (index, gap) => {
          const weight = share * Math.exp(-(gap * gap) / (2 * ROAD_HEIGHT_SPREAD_M ** 2)) + 1e-9;
          weighted[index] += weight * height;
          weights[index] += weight;
          influence[index] = Math.max(influence[index], 1 - smoothstep(flat, flat + ROAD_BLEND_M, gap));
          if (gap < flat) this.roadBed[index] = ROAD_BED_DEPTH_M;
        });
      });
    });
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

  cutBelow(line: Polyline, widthAt: (s: number) => number, heightAt: (s: number) => number, toStreet?: Float32Array): void {
    const poses = line.resampled(ROAD_SAMPLE_M);
    poses.forEach(({ x, z }, i) => {
      const s = (i / (poses.length - 1)) * line.length;
      const flat = widthAt(s) + CUT_MARGIN_M;
      const height = heightAt(s) - CUT_DEPTH_M;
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
    forEachPointInside(this.shape, surface, visit);
  }

  #forEachVertexWithin(x: number, z: number, radius: number, visit: (index: number, gap: number) => void): void {
    forEachPointInBox(this.shape, { minX: x - radius, maxX: x + radius, minZ: z - radius, maxZ: z + radius }, (index, vx, vz) => {
      const squared = (vx - x) ** 2 + (vz - z) ** 2;
      if (squared <= radius ** 2) visit(index, Math.sqrt(squared));
    });
  }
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
