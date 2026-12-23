import { clamp } from "../easing";
import type { Shell, Vec3 } from "./shell";
import type { SurfaceName } from "./surfaces";

export type StationRow = readonly number[];
export type WheelArches = { centers: readonly number[]; height: number; radius: number; wellX: number; floorY: number };
export type LoftOptions = { step: number; arches?: WheelArches; isPlain?: boolean };

type Corner = { x: number; y: number };
type SidePoint = Corner & { outX: number; outY: number };
type Slice = { z: number; corners: Corner[] };
type Curve = (at: number) => number;

const ARCH_SLICES = 12;
const ARCH_EDGE_M = 0.002;
const SAME_SLICE_M = 0.001;
const WELL_COVER_M = 0.03;
const WIDEST_FACE_M = 0.12;
const CAP_FRACTIONS = [0, 0.25, 0.5, 0.75, 1];
const PLAIN_CAP = [0, 1];

export class LoftProfile {
  readonly stations: readonly number[];
  readonly #curves: { x: Curve; y: Curve }[] = [];

  constructor(rows: readonly StationRow[]) {
    this.stations = rows.map(([z]) => z);
    for (let column = 1; column < rows[0].length; column += 2) {
      const xs = rows.map((row) => row[column]);
      const ys = rows.map((row) => row[column + 1]);
      this.#curves.push({ x: monotoneCurve(this.stations, xs), y: monotoneCurve(this.stations, ys) });
    }
  }

  get front(): number {
    return this.stations[0];
  }

  get rear(): number {
    return this.stations[this.stations.length - 1];
  }

  cornersAt(z: number): Corner[] {
    return this.#curves.map(({ x, y }) => ({ x: x(z), y: y(z) }));
  }

  sidePointAt(z: number, y: number): SidePoint {
    const corners = this.cornersAt(z);
    const crest = corners.findIndex((corner, i) => i === corners.length - 1 || corners[i + 1].y < corner.y);
    let index = 0;
    while (index < crest - 1 && corners[index + 1].y < y) index++;
    const low = corners[index];
    const high = corners[index + 1];
    const t = clamp((y - low.y) / (high.y - low.y), 0, 1);
    const lowOut = outwardAt(corners, index);
    const highOut = outwardAt(corners, index + 1);
    return {
      x: mix(low.x, high.x, t),
      y: mix(low.y, high.y, t),
      outX: mix(lowOut.x, highOut.x, t),
      outY: mix(lowOut.y, highOut.y, t),
    };
  }
}

export function buildLoft(shell: Shell, profile: LoftProfile, skin: SurfaceName, options: LoftOptions): void {
  const underRows = options.arches ? 3 : 0;
  const caps = options.isPlain ? PLAIN_CAP : CAP_FRACTIONS;
  const plainSlices = slicePositions(profile, options).map((z) => sliceAt(profile, z, options.arches));
  const slices = options.isPlain ? plainSlices : splitWideFaces(plainSlices, underRows);
  for (let j = 0; j < slices.length - 1; j++) {
    const near = slices[j];
    const far = slices[j + 1];
    for (let i = 0; i < near.corners.length - 1; i++) {
      const surface = i < underRows ? "well" : skin;
      shell.quadOnBothSides(vertex(near, i), vertex(near, i + 1), vertex(far, i + 1), vertex(far, i), surface);
    }
  }
  capEnd(shell, slices[0], { skin, caps, firstRow: underRows, isRear: false });
  capEnd(shell, slices[slices.length - 1], { skin, caps, firstRow: underRows, isRear: true });
}

function splitWideFaces(slices: readonly Slice[], firstRow: number): Slice[] {
  const pieces = slices[0].corners.slice(1).map((_, row) => {
    if (row < firstRow) return 1;
    const widest = Math.max(...slices.map(({ corners }) => Math.abs(corners[row + 1].x - corners[row].x)));
    return Math.max(1, Math.ceil(widest / WIDEST_FACE_M));
  });
  return slices.map(({ z, corners }) => {
    const split = pieces.flatMap((count, row) => between(corners[row], corners[row + 1], count));
    return { z, corners: [...split, corners[corners.length - 1]] };
  });
}

function between(from: Corner, to: Corner, count: number): Corner[] {
  return Array.from({ length: count }, (_, piece) => ({ x: mix(from.x, to.x, piece / count), y: mix(from.y, to.y, piece / count) }));
}

function slicePositions(profile: LoftProfile, { step, arches }: LoftOptions): number[] {
  const positions = profile.stations.flatMap((z, i) => {
    const next = profile.stations[i + 1];
    if (next === undefined) return [z];
    const pieces = Math.max(1, Math.round((next - z) / step));
    return Array.from({ length: pieces }, (_, piece) => z + ((next - z) * piece) / pieces);
  });
  for (const center of arches?.centers ?? []) {
    const { radius } = arches as WheelArches;
    for (let i = 1; i < ARCH_SLICES; i++) positions.push(center - Math.cos((i / ARCH_SLICES) * Math.PI) * radius);
    for (const edge of [center - radius, center + radius]) positions.push(edge - ARCH_EDGE_M, edge + ARCH_EDGE_M);
  }
  positions.sort((a, b) => a - b);
  return positions.filter((z, i) => i === 0 || z - positions[i - 1] > SAME_SLICE_M);
}

function sliceAt(profile: LoftProfile, z: number, arches: WheelArches | undefined): Slice {
  const corners = profile.cornersAt(z);
  if (!arches) return { z, corners };
  const { wellX } = arches;
  const floorY = Math.max(arches.floorY, corners[0].y);
  const top = archTopAt(z, arches);
  const side = top === undefined ? corners : clipBelow(corners, top);
  const ceilingY = Math.max(floorY, Math.min(side[0].y, topYAt(corners, wellX) - WELL_COVER_M));
  return { z, corners: [{ x: 0, y: floorY }, { x: wellX, y: floorY }, { x: wellX, y: ceilingY }, ...side] };
}

function topYAt(corners: readonly Corner[], x: number): number {
  for (let i = corners.length - 1; i > 0; i--) {
    const inner = corners[i];
    const outer = corners[i - 1];
    if (x <= outer.x) return mix(inner.y, outer.y, (x - inner.x) / (outer.x - inner.x));
  }
  return corners[0].y;
}

function outwardAt(corners: readonly Corner[], index: number): Corner {
  const before = corners[Math.max(0, index - 1)];
  const after = corners[Math.min(corners.length - 1, index + 1)];
  const length = Math.hypot(after.x - before.x, after.y - before.y);
  return { x: (after.y - before.y) / length, y: (before.x - after.x) / length };
}

function mix(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

export function archTopAt(z: number, { centers, radius, height }: WheelArches): number | undefined {
  const center = centers.find((candidate) => Math.abs(z - candidate) < radius);
  return center === undefined ? undefined : height + Math.sqrt(radius ** 2 - (z - center) ** 2);
}

function clipBelow(corners: readonly Corner[], y: number): Corner[] {
  const x = xAtHeight(corners, y);
  const firstAbove = corners.findIndex((corner) => corner.y >= y);
  return corners.map((corner, i) => (i < firstAbove ? { x, y } : corner));
}

function xAtHeight(corners: readonly Corner[], y: number): number {
  for (let i = 0; i < corners.length - 1; i++) {
    const low = corners[i];
    const high = corners[i + 1];
    if (y <= low.y) return low.x;
    if (y > high.y) continue;
    return low.x + ((high.x - low.x) * (y - low.y)) / (high.y - low.y);
  }
  return corners[corners.length - 1].x;
}

function vertex({ z, corners }: Slice, index: number): Vec3 {
  return [corners[index].x, corners[index].y, z];
}

type Cap = { skin: SurfaceName; caps: readonly number[]; firstRow: number; isRear: boolean };

function capEnd(shell: Shell, { z, corners }: Slice, { skin, caps, firstRow, isRear }: Cap): void {
  for (let i = firstRow; i < corners.length - 1; i++) {
    const low = corners[i];
    const high = corners[i + 1];
    for (let k = 0; k < caps.length - 1; k++) {
      const inner = caps[k];
      const outer = caps[k + 1];
      const ring: Vec3[] = [
        [low.x * inner, low.y, z],
        [high.x * inner, high.y, z],
        [high.x * outer, high.y, z],
        [low.x * outer, low.y, z],
      ];
      const [a, b, c, d] = isRear ? ring.reverse() : ring;
      shell.quadOnBothSides(a, b, c, d, skin);
    }
  }
}

function monotoneCurve(xs: readonly number[], ys: readonly number[]): Curve {
  const secants = xs.slice(1).map((x, i) => (ys[i + 1] - ys[i]) / (x - xs[i]));
  const slopes = xs.map((_, i) => {
    if (i === 0) return secants[0];
    if (i === xs.length - 1) return secants[i - 1];
    if (secants[i - 1] * secants[i] <= 0) return 0;
    return (2 * secants[i - 1] * secants[i]) / (secants[i - 1] + secants[i]);
  });
  return (at) => {
    let index = 0;
    while (index < xs.length - 2 && at > xs[index + 1]) index++;
    const span = xs[index + 1] - xs[index];
    const t = Math.min(1, Math.max(0, (at - xs[index]) / span));
    const rest = 1 - t;
    return (
      ys[index] * (1 + 2 * t) * rest * rest +
      slopes[index] * span * t * rest * rest +
      ys[index + 1] * t * t * (3 - 2 * t) -
      slopes[index + 1] * span * t * t * rest
    );
  };
}
