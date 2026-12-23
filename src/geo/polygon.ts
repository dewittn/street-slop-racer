import type { Point } from "./projection";

export type Polygon = { ring: Point[]; holes: Point[][] };
export type Box = { minX: number; maxX: number; minZ: number; maxZ: number };

const JOIN_TOLERANCE_M = 0.05;

export function signedArea(ring: readonly Point[]): number {
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    twice += a.x * b.z - b.x * a.z;
  }
  return twice / 2;
}

export function boxOf(points: readonly Point[]): Box {
  const box = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const { x, z } of points) {
    box.minX = Math.min(box.minX, x);
    box.maxX = Math.max(box.maxX, x);
    box.minZ = Math.min(box.minZ, z);
    box.maxZ = Math.max(box.maxZ, z);
  }
  return box;
}

export function pointBox({ x, z }: Point): Box {
  return { minX: x, maxX: x, minZ: z, maxZ: z };
}

export function isInsideBox({ x, z }: Point, { minX, maxX, minZ, maxZ }: Box): boolean {
  return x >= minX && x < maxX && z >= minZ && z < maxZ;
}

export function centerOf(points: readonly Point[]): Point {
  const box = boxOf(points);
  return { x: (box.minX + box.maxX) / 2, z: (box.minZ + box.maxZ) / 2 };
}

export function isInsideRing(point: Point, ring: readonly Point[]): boolean {
  let isInside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.z > point.z === b.z > point.z) continue;
    if (point.x < ((b.x - a.x) * (point.z - a.z)) / (b.z - a.z) + a.x) isInside = !isInside;
  }
  return isInside;
}

export function crossingsAt(z: number, ring: readonly Point[]): number[] {
  const crossings: number[] = [];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i];
    const b = ring[j];
    if (a.z > z !== b.z > z) crossings.push(((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x);
  }
  return crossings.sort((first, second) => first - second);
}

export function isInsidePolygon(point: Point, { ring, holes }: Polygon): boolean {
  return isInsideRing(point, ring) && !holes.some((hole) => isInsideRing(point, hole));
}

export function openRing(points: readonly Point[]): Point[] {
  const ring = points.filter((point, i) => i === 0 || !isSamePlace(point, points[i - 1]));
  if (ring.length > 1 && isSamePlace(ring[0], ring[ring.length - 1])) ring.pop();
  return ring;
}

export function joinRings(pieces: readonly Point[][]): Point[][] {
  const remaining = pieces.filter((piece) => piece.length > 1).map((piece) => [...piece]);
  const rings: Point[][] = [];
  while (remaining.length > 0) {
    let current = remaining.pop() as Point[];
    let next = takeContinuation(current, remaining);
    while (next) {
      current = [...current, ...next.slice(1)];
      next = takeContinuation(current, remaining);
    }
    const ring = openRing(current);
    if (ring.length >= 3 && isSamePlace(current[0], current[current.length - 1])) rings.push(ring);
  }
  return rings;
}

function takeContinuation(current: Point[], remaining: Point[][]): Point[] | undefined {
  const end = current[current.length - 1];
  if (isSamePlace(current[0], end)) return undefined;
  const index = remaining.findIndex((piece) => isSamePlace(piece[0], end) || isSamePlace(piece[piece.length - 1], end));
  if (index < 0) return undefined;
  const [piece] = remaining.splice(index, 1);
  return isSamePlace(piece[0], end) ? piece : piece.reverse();
}

function isSamePlace(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < JOIN_TOLERANCE_M && Math.abs(a.z - b.z) < JOIN_TOLERANCE_M;
}
