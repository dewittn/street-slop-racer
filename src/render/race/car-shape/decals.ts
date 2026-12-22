import { clipByEdge } from "./clip";
import { hideWithPanel } from "./panels";
import type { Facets } from "./shell";
import type { SurfaceName } from "./surfaces";

export type DecalSide = "front" | "rear" | "side" | "top";
export type DecalSpec = {
  on: string;
  from: string;
  surface: string;
  shape: number[][];
  round?: number;
  mirror?: boolean;
};

type Flat = { u: number; v: number };
type Frame = { u: number; v: number; halfWidth: number; halfHeight: number };
type View = { axis: number; sign: number; u: number; v: number };

const VIEWS: Record<DecalSide, readonly View[]> = {
  front: [{ axis: 2, sign: -1, u: 0, v: 1 }],
  rear: [{ axis: 2, sign: 1, u: 0, v: 1 }],
  side: [
    { axis: 0, sign: 1, u: 2, v: 1 },
    { axis: 0, sign: -1, u: 2, v: 1 },
  ],
  top: [{ axis: 1, sign: 1, u: 0, v: 2 }],
};
const FACING_LIMIT = 0.06;
const HULL_END_M = 1.72;
const CORNER_STEPS = 4;
const FIRST_LIFT_M = 0.004;
const LIFT_STEP_M = 0.0007;

export function applyDecals(specs: readonly DecalSpec[], on: string, base: Facets): Facets {
  const positions: number[] = [];
  const normals: number[] = [];
  const surfaces: SurfaceName[] = [];
  const details: number[] = [];
  const panels: number[] = [];
  specs.forEach((spec, order) => {
    if (spec.on !== on) return;
    const lift = FIRST_LIFT_M + order * LIFT_STEP_M;
    for (const outline of outlinesOf(spec)) {
      const frame = frameOf(outline);
      for (const view of VIEWS[spec.from as DecalSide]) {
        forEachPiece(base, outline, frame, view, on === "hull", (piece, face) => {
          pushFan(piece, lift, positions, normals);
          pushDetails(piece, frame, details);
          for (let i = 2; i < piece.length; i++) {
            surfaces.push(spec.surface as SurfaceName);
            panels.push(base.panels?.[face] ?? 0);
          }
        });
      }
    }
  });
  const facets = { positions: new Float32Array(positions), normals: new Float32Array(normals), surfaces, details: new Float32Array(details) };
  return hideWithPanel(facets, new Uint8Array(panels));
}

function frameOf(outline: readonly Flat[]): Frame {
  const us = outline.map(({ u }) => u);
  const vs = outline.map(({ v }) => v);
  const [left, right, low, high] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
  return { u: (left + right) / 2, v: (low + high) / 2, halfWidth: (right - left) / 2, halfHeight: (high - low) / 2 };
}

function outlinesOf({ shape, round = 0, mirror }: DecalSpec): Flat[][] {
  const outline = roundOff(
    shape.map(([u, v]) => ({ u, v })),
    round,
  );
  const result = [counterClockwise(outline)];
  if (mirror) result.push(counterClockwise(outline.map(({ u, v }) => ({ u: -u, v }))));
  return result;
}

function roundOff(outline: Flat[], radius: number): Flat[] {
  if (radius === 0) return outline;
  return outline.flatMap((corner, i) => {
    const before = towards(corner, outline[(i + outline.length - 1) % outline.length], radius);
    const after = towards(corner, outline[(i + 1) % outline.length], radius);
    return Array.from({ length: CORNER_STEPS + 1 }, (_, step) => {
      const t = step / CORNER_STEPS;
      const bend = 2 * t * (1 - t);
      return {
        u: before.u * (1 - t) ** 2 + corner.u * bend + after.u * t * t,
        v: before.v * (1 - t) ** 2 + corner.v * bend + after.v * t * t,
      };
    });
  });
}

function towards(from: Flat, to: Flat, distance: number): Flat {
  const span = Math.hypot(to.u - from.u, to.v - from.v);
  const t = Math.min(0.5, distance / span);
  return { u: from.u + (to.u - from.u) * t, v: from.v + (to.v - from.v) * t };
}

function counterClockwise(outline: Flat[]): Flat[] {
  const area = outline.reduce((total, a, i) => {
    const b = outline[(i + 1) % outline.length];
    return total + a.u * b.v - b.u * a.v;
  }, 0);
  return area >= 0 ? outline : [...outline].reverse();
}

type Visit = (piece: number[][], face: number) => void;

function forEachPiece(base: Facets, outline: Flat[], frame: Frame, view: View, isHull: boolean, visit: Visit): void {
  const { positions, normals, surfaces } = base;
  const isEndOn = isHull && view.axis === 2;
  for (let face = 0; face < surfaces.length; face++) {
    if (surfaces[face] !== "paint") continue;
    const start = face * 9;
    if (isEndOn && positions[start + 2] * view.sign < HULL_END_M) continue;
    if (!isFacing(normals, start, view) || isBeside(positions, start, view, frame)) continue;
    const corners = [start, start + 3, start + 6].map((at) => [
      positions[at + view.u],
      positions[at + view.v],
      ...positions.subarray(at, at + 3),
      ...normals.subarray(at, at + 3),
    ]);
    const piece = clipTo(corners, outline);
    if (piece.length >= 3) visit(piece, face);
  }
}

function isFacing(normals: Float32Array, start: number, { axis, sign }: View): boolean {
  const at = start + axis;
  return Math.min(normals[at] * sign, normals[at + 3] * sign, normals[at + 6] * sign) >= FACING_LIMIT;
}

function isBeside(positions: Float32Array, start: number, view: View, { u, v, halfWidth, halfHeight }: Frame): boolean {
  const [a, b] = [start + view.u, start + view.v];
  return (
    Math.min(positions[a], positions[a + 3], positions[a + 6]) > u + halfWidth ||
    Math.max(positions[a], positions[a + 3], positions[a + 6]) < u - halfWidth ||
    Math.min(positions[b], positions[b + 3], positions[b + 6]) > v + halfHeight ||
    Math.max(positions[b], positions[b + 3], positions[b + 6]) < v - halfHeight
  );
}

function clipTo(corners: number[][], outline: Flat[]): number[][] {
  let piece = corners;
  for (let i = 0; i < outline.length && piece.length > 0; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    const gapOf = ([u, v]: number[]) => (b.u - a.u) * (v - a.v) - (b.v - a.v) * (u - a.u);
    piece = clipByEdge(piece, gapOf);
  }
  return piece;
}

function pushDetails(piece: number[][], { u, v, halfWidth, halfHeight }: Frame, details: number[]): void {
  for (let i = 2; i < piece.length; i++) {
    for (const vertex of [piece[0], piece[i - 1], piece[i]]) details.push(vertex[0] - u, vertex[1] - v, halfWidth, halfHeight);
  }
}

function pushFan(piece: number[][], lift: number, positions: number[], normals: number[]): void {
  for (let i = 2; i < piece.length; i++) {
    for (const [, , x, y, z, nx, ny, nz] of [piece[0], piece[i - 1], piece[i]]) {
      positions.push(x + nx * lift, y + ny * lift, z + nz * lift);
      normals.push(nx, ny, nz);
    }
  }
}
