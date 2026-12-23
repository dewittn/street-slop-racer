import type { Point } from "./projection";

export type Pose = Point & { dirX: number; dirZ: number };
export type Nearest = { s: number; distance: number; side: number; point: Pose };

const MIN_SEGMENT_M = 0.01;
const MAX_CORNER_CUT_M = 5;

export class Polyline {
  readonly points: readonly Point[];
  readonly length: number;
  readonly #starts: Float64Array;

  constructor(points: readonly Point[]) {
    this.points = dropRepeats(points);
    if (this.points.length < 2) throw new Error("a polyline needs two distinct points");
    this.#starts = new Float64Array(this.points.length);
    for (let i = 1; i < this.points.length; i++) {
      this.#starts[i] = this.#starts[i - 1] + distance(this.points[i - 1], this.points[i]);
    }
    this.length = this.#starts[this.points.length - 1];
  }

  at(s: number): Pose {
    const target = Math.min(Math.max(s, 0), this.length);
    const index = this.#segmentAt(target);
    const a = this.points[index];
    const b = this.points[index + 1];
    const span = this.#starts[index + 1] - this.#starts[index];
    const t = (target - this.#starts[index]) / span;
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dirX: (b.x - a.x) / span, dirZ: (b.z - a.z) / span };
  }

  offsetAt(s: number, right: number): Pose {
    const pose = this.at(s);
    return { ...pose, x: pose.x - pose.dirZ * right, z: pose.z + pose.dirX * right };
  }

  smoothAt(s: number, reach: number): Pose {
    const centre = this.at(s);
    const before = this.at(s - reach);
    const after = this.at(s + reach);
    const span = distance(before, after) || 1;
    return { x: centre.x, z: centre.z, dirX: (after.x - before.x) / span, dirZ: (after.z - before.z) / span };
  }

  nearest(point: Point, fromS = 0, toS = this.length): Nearest {
    const first = this.#segmentAt(Math.max(0, fromS));
    const last = this.#segmentAt(Math.min(this.length, toS));
    let best = { s: 0, distanceSquared: Infinity, index: first };
    for (let i = first; i <= last; i++) {
      const hit = projectOnSegment(point, this.points[i], this.points[i + 1]);
      if (hit.distanceSquared >= best.distanceSquared) continue;
      const span = this.#starts[i + 1] - this.#starts[i];
      best = { s: this.#starts[i] + hit.t * span, distanceSquared: hit.distanceSquared, index: i };
    }
    const pose = this.at(best.s);
    const side = (point.x - pose.x) * -pose.dirZ + (point.z - pose.z) * pose.dirX;
    return { s: best.s, distance: Math.sqrt(best.distanceSquared), side, point: pose };
  }

  resampled(step: number): Pose[] {
    const count = Math.max(1, Math.ceil(this.length / step));
    return Array.from({ length: count + 1 }, (_, i) => this.at((i / count) * this.length));
  }

  reversed(): Polyline {
    return new Polyline([...this.points].reverse());
  }

  slice(fromS: number, toS: number): Point[] {
    const inner = this.points.filter((_, i) => this.#starts[i] > fromS && this.#starts[i] < toS);
    const start = this.at(fromS);
    const end = this.at(toS);
    return [{ x: start.x, z: start.z }, ...inner, { x: end.x, z: end.z }];
  }

  #segmentAt(s: number): number {
    let low = 0;
    let high = this.points.length - 2;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.#starts[middle] <= s) low = middle;
      else high = middle - 1;
    }
    return low;
  }
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function projectOnSegment(point: Point, a: Point, b: Point): { t: number; distanceSquared: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lengthSquared = dx * dx + dz * dz;
  const raw = lengthSquared === 0 ? 0 : ((point.x - a.x) * dx + (point.z - a.z) * dz) / lengthSquared;
  const t = Math.min(1, Math.max(0, raw));
  const offX = point.x - (a.x + dx * t);
  const offZ = point.z - (a.z + dz * t);
  return { t, distanceSquared: offX * offX + offZ * offZ };
}

export function roundCorners(points: readonly Point[], passes = 2): Point[] {
  let current = [...points];
  for (let pass = 0; pass < passes; pass++) {
    if (current.length < 3) return current;
    const next: Point[] = [current[0]];
    for (let i = 0; i < current.length - 1; i++) {
      const cut = Math.min(0.25, MAX_CORNER_CUT_M / Math.max(MIN_SEGMENT_M, distance(current[i], current[i + 1])));
      if (i > 0) next.push(between(current[i], current[i + 1], cut));
      if (i < current.length - 2) next.push(between(current[i], current[i + 1], 1 - cut));
    }
    next.push(current[current.length - 1]);
    current = next;
  }
  return current;
}

export function segmentsCross(a: Point, b: Point, c: Point, d: Point): number | undefined {
  const rX = b.x - a.x;
  const rZ = b.z - a.z;
  const sX = d.x - c.x;
  const sZ = d.z - c.z;
  const denominator = rX * sZ - rZ * sX;
  if (Math.abs(denominator) < 1e-9) return undefined;
  const t = ((c.x - a.x) * sZ - (c.z - a.z) * sX) / denominator;
  const u = ((c.x - a.x) * rZ - (c.z - a.z) * rX) / denominator;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : undefined;
}

function between(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}

function dropRepeats(points: readonly Point[]): Point[] {
  const kept: Point[] = [];
  for (const point of points) {
    const previous = kept[kept.length - 1];
    if (!previous || distance(previous, point) > MIN_SEGMENT_M) kept.push({ x: point.x, z: point.z });
  }
  return kept;
}
