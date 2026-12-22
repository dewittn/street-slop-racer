import type { Point } from "../../geo/projection";
import { deckHeightAt, type Deck } from "../../world/bridges";
import type { Ground } from "../../world/ground";
import type { RoadEdge } from "../../world/road-network";
import { look, type Rgb } from "./look";
import type { MeshBuilder, Surface } from "./mesh-builder";

export type StreetPose = Point & { dirX: number; dirZ: number };
export type Uv = (at: Point, s: number, offset: number) => readonly [number, number];
export type Covered = (at: Point, s: number) => boolean;
export type Column = { offset: number; colour: Rgb; drop?: number; lean?: number; whenCovered?: { colour: Rgb; drop: number } };
export type Strip = { from: number; to: number; columns: readonly Column[]; lift: number; surface: Surface; uv: Uv; isCovered?: Covered };

export type StreetSpan = { frame: StreetFrame; from: number; to: number };

type Row = { vertices: number[]; isSunk: boolean };

const DIRECTION_REACH_M = 1.2;
const SLOPE_REACH_M = 1.5;
const MIN_ROW_GAP_M = 0.05;

export class StreetFrame {
  readonly edge: RoadEdge;
  readonly #ground: Ground;
  readonly #deck: Deck | undefined;
  readonly #rowM: number;

  constructor(edge: RoadEdge, ground: Ground, deck: Deck | undefined) {
    this.edge = edge;
    this.#ground = ground;
    this.#deck = deck;
    this.#rowM = edge.line.length / Math.ceil(edge.line.length / look.streets.rowM);
  }

  spans(): StreetSpan[] {
    const { length } = this.edge.line;
    const count = Math.max(1, Math.round(length / look.streets.spanM));
    const cut = (i: number) => (i === count ? length : Math.round((length * i) / count / this.#rowM) * this.#rowM);
    return Array.from({ length: count }, (_, i) => ({ frame: this, from: cut(i), to: cut(i + 1) }));
  }

  poseAt(s: number): StreetPose {
    const { line } = this.edge;
    const centre = line.at(s);
    const before = line.at(s - DIRECTION_REACH_M);
    const after = line.at(s + DIRECTION_REACH_M);
    const length = Math.hypot(after.x - before.x, after.z - before.z) || 1;
    return { x: centre.x, z: centre.z, dirX: (after.x - before.x) / length, dirZ: (after.z - before.z) / length };
  }

  heightAt(point: Point, s: number): number {
    return this.#deck ? deckHeightAt(this.#deck, s) : this.#ground.terrain.at(point.x, point.z);
  }

  normalAt(pose: StreetPose, s: number): Rgb {
    if (this.#deck) return this.#deckNormal(this.#deck, pose, s);
    return terrainNormal(this.#ground, pose);
  }

  rowsBetween(from: number, to: number): number[] {
    const rows = [from];
    for (let i = Math.floor(from / this.#rowM) + 1; i * this.#rowM < to - MIN_ROW_GAP_M; i++) {
      if (i * this.#rowM > from + MIN_ROW_GAP_M) rows.push(i * this.#rowM);
    }
    rows.push(to);
    return rows;
  }

  #deckNormal(deck: Deck, pose: StreetPose, s: number): Rgb {
    const before = Math.max(0, s - SLOPE_REACH_M);
    const after = Math.min(deck.line.length, s + SLOPE_REACH_M);
    const slope = (deckHeightAt(deck, after) - deckHeightAt(deck, before)) / Math.max(MIN_ROW_GAP_M, after - before);
    const scale = 1 / Math.hypot(1, slope);
    return [-slope * pose.dirX * scale, scale, -slope * pose.dirZ * scale];
  }
}

export function terrainNormal({ terrain }: Ground, { x, z }: Point): Rgb {
  const slopeX = (terrain.at(x + SLOPE_REACH_M, z) - terrain.at(x - SLOPE_REACH_M, z)) / (SLOPE_REACH_M * 2);
  const slopeZ = (terrain.at(x, z + SLOPE_REACH_M) - terrain.at(x, z - SLOPE_REACH_M)) / (SLOPE_REACH_M * 2);
  const scale = 1 / Math.hypot(slopeX, 1, slopeZ);
  return [-slopeX * scale, scale, -slopeZ * scale];
}

export function layStrip(builder: MeshBuilder, frame: StreetFrame, strip: Strip): void {
  if (strip.to - strip.from < MIN_ROW_GAP_M) return;
  builder.covered(strip.surface).shaded(1);
  let previous: Row | undefined;
  for (const s of frame.rowsBetween(strip.from, strip.to)) {
    const row = layRow(builder, frame, strip, s);
    if (previous && !(previous.isSunk && row.isSunk)) joinRows(builder, previous.vertices, row.vertices);
    previous = row;
  }
}

function layRow(builder: MeshBuilder, frame: StreetFrame, { columns, lift, uv, isCovered }: Strip, s: number): Row {
  const pose = frame.poseAt(s);
  const normal = frame.normalAt(pose, s);
  let isSunk = true;
  const vertices = columns.map(({ offset, colour: usual, drop: usualDrop = 0, lean = 0, whenCovered }) => {
    const point = { x: pose.x - pose.dirZ * offset, z: pose.z + pose.dirX * offset };
    const covered = whenCovered && isCovered?.(point, s) ? whenCovered : undefined;
    const { colour, drop } = covered ?? { colour: usual, drop: usualDrop };
    if (!covered?.drop) isSunk = false;
    const [u, v] = uv(point, s, offset);
    builder.facing(...leaning(normal, pose, lean));
    return builder.tinted(colour).vertex(point.x, frame.heightAt(point, s) + lift - drop, point.z, u, v);
  });
  return { vertices, isSunk };
}

function leaning([x, y, z]: Rgb, { dirX, dirZ }: StreetPose, lean: number): Rgb {
  if (lean === 0) return [x, y, z];
  const upright = Math.sqrt(1 - lean * lean);
  return [x * upright - dirZ * lean, y * upright, z * upright + dirX * lean];
}

function joinRows(builder: MeshBuilder, near: readonly number[], far: readonly number[]): void {
  for (let i = 0; i < near.length - 1; i++) builder.quad(near[i], near[i + 1], far[i + 1], far[i]);
}

export function spread(from: number, to: number, spacing: number, colour: Rgb): Column[] {
  const count = Math.max(1, Math.ceil((to - from) / spacing));
  return Array.from({ length: count + 1 }, (_, i) => ({ offset: from + ((to - from) * i) / count, colour }));
}
