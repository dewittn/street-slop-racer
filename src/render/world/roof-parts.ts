import { isInsideRing, signedArea } from "../../geo/polygon";
import { distance } from "../../geo/polyline";
import type { Point } from "../../geo/projection";

export type RoofPart = { centre: Point; along: Point; halfLength: number; halfWidth: number; isWing: boolean };
type Span = { u0: number; u1: number; v0: number; v1: number };
type Frame = { cos: number; sin: number };
type Find = { left: number; right: number; top: number; bottom: number; fresh: number; size: number };
type Cells = { us: number[]; vs: number[]; isIn: boolean[][] };

const SQUARE_TOLERANCE = 0.21;
const LEAST_SQUARE_SHARE = 0.88;
const LEAST_EDGE_M = 0.4;
const SNAP_M = 0.5;
const MOST_LINES = 13;
const MOST_PARTS = 5;
const LEAST_PART_M2 = 5;
const LEAST_BOX_SHARE = 0.86;
const SAME_M2 = 0.01;

export function roofParts(ring: readonly Point[]): RoofPart[] | undefined {
  const frame = frameOf(ring);
  const local = ring.map(({ x, z }) => ({ x: x * frame.cos + z * frame.sin, z: z * frame.cos - x * frame.sin }));
  const spans = isSquare(local) ? spansOf(local) : wholeBox(local);
  if (!spans || spans.length === 0) return undefined;
  const [body, ...wings] = spans;
  const isBodyAlongU = body.u1 - body.u0 >= body.v1 - body.v0;
  return [toPart(body, isBodyAlongU, false, frame), ...wings.map((wing) => wingPart(wing, body, isBodyAlongU, frame))];
}

function frameOf(ring: readonly Point[]): Frame {
  const longest = ring.reduce((best, point, i) => {
    const next = ring[(i + 1) % ring.length];
    const length = distance(point, next);
    return length > best.length ? { length, cos: (next.x - point.x) / length, sin: (next.z - point.z) / length } : best;
  }, { length: 0, cos: 1, sin: 0 });
  return { cos: longest.cos, sin: longest.sin };
}

function isSquare(ring: readonly Point[]): boolean {
  let [square, total] = [0, 0];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const [du, dv] = [Math.abs(b.x - a.x), Math.abs(b.z - a.z)];
    const length = Math.hypot(du, dv);
    total += length;
    if (Math.min(du, dv) <= length * SQUARE_TOLERANCE) square += length;
  });
  return square / total >= LEAST_SQUARE_SHARE;
}

function wholeBox(ring: readonly Point[]): Span[] | undefined {
  const box = { u0: Math.min(...ring.map(({ x }) => x)), u1: Math.max(...ring.map(({ x }) => x)), v0: Math.min(...ring.map(({ z }) => z)), v1: Math.max(...ring.map(({ z }) => z)) };
  return Math.abs(signedArea(ring)) / sizeOf(box) >= LEAST_BOX_SHARE ? [box] : undefined;
}

function spansOf(ring: readonly Point[]): Span[] | undefined {
  const cells = cellsOf(ring);
  if (cells.us.length > MOST_LINES || cells.vs.length > MOST_LINES) return wholeBox(ring);
  const isCovered = cells.isIn.map((row) => row.map(() => false));
  const found: Span[] = [];
  while (found.length < MOST_PARTS) {
    const best = largestSpan(cells, isCovered);
    if (!best || best.fresh < LEAST_PART_M2) break;
    found.push({ u0: cells.us[best.left], u1: cells.us[best.right], v0: cells.vs[best.top], v1: cells.vs[best.bottom] });
    for (let v = best.top; v < best.bottom; v++) isCovered[v].fill(true, best.left, best.right);
  }
  return found.length > 0 ? found : wholeBox(ring);
}

function cellsOf(ring: readonly Point[]): Cells {
  const [us, vs]: [number[], number[]] = [[], []];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const [du, dv] = [Math.abs(b.x - a.x), Math.abs(b.z - a.z)];
    if (Math.max(du, dv) < LEAST_EDGE_M) return;
    if (du > dv) vs.push((a.z + b.z) / 2);
    else us.push((a.x + b.x) / 2);
  });
  const [columns, rows] = [snapped(us), snapped(vs)];
  const isIn = rows.slice(1).map((bottom, row) =>
    columns.slice(1).map((right, column) => isInsideRing({ x: (columns[column] + right) / 2, z: (rows[row] + bottom) / 2 }, ring)),
  );
  return { us: columns, vs: rows, isIn };
}

function snapped(values: number[]): number[] {
  const kept: number[] = [];
  for (const value of values.sort((a, b) => a - b)) {
    if (kept.length === 0 || value - kept[kept.length - 1] > SNAP_M) kept.push(value);
  }
  return kept;
}

function largestSpan(cells: Cells, isCovered: readonly boolean[][]): Find | undefined {
  let best: Find | undefined;
  for (let top = 0; top < cells.isIn.length; top++) {
    for (let left = 0; left < cells.us.length - 1; left++) best = largestFrom(cells, isCovered, top, left, best);
  }
  return best;
}

function largestFrom(cells: Cells, isCovered: readonly boolean[][], top: number, left: number, known: Find | undefined): Find | undefined {
  const { us, vs, isIn } = cells;
  const fresh = new Array<number>(us.length).fill(0);
  let best = known;
  let widest = us.length - 1;
  for (let bottom = top; bottom < isIn.length && widest > left; bottom++) {
    widest = addRow(cells, isCovered[bottom], { row: bottom, left, widest }, fresh);
    for (let right = left + 1; right <= widest; right++) {
      const size = (us[right] - us[left]) * (vs[bottom + 1] - vs[top]);
      const gain = fresh[right] - (best?.fresh ?? 0);
      if (gain > SAME_M2 || (best && gain > -SAME_M2 && size > best.size)) best = { left, right, top, bottom: bottom + 1, fresh: fresh[right], size };
    }
  }
  return best;
}

function addRow({ us, vs, isIn }: Cells, isCovered: readonly boolean[], { row, left, widest }: { row: number; left: number; widest: number }, fresh: number[]): number {
  let added = 0;
  let column = left;
  for (; column < widest && isIn[row][column]; column++) {
    if (!isCovered[column]) added += (us[column + 1] - us[column]) * (vs[row + 1] - vs[row]);
    fresh[column + 1] += added;
  }
  return column;
}

function wingPart(wing: Span, body: Span, isBodyAlongU: boolean, frame: Frame): RoofPart {
  const clipped = { ...wing };
  const [middleU, middleV] = [(body.u0 + body.u1) / 2, (body.v0 + body.v1) / 2];
  const isAcross = isBodyAlongU ? wing.v0 < body.v0 - SNAP_M || wing.v1 > body.v1 + SNAP_M : wing.u0 < body.u0 - SNAP_M || wing.u1 > body.u1 + SNAP_M;
  if (isBodyAlongU && isAcross) {
    if (Math.abs(wing.v1 - body.v1) < SNAP_M) clipped.v1 = middleV;
    if (Math.abs(wing.v0 - body.v0) < SNAP_M) clipped.v0 = middleV;
  }
  if (!isBodyAlongU && isAcross) {
    if (Math.abs(wing.u1 - body.u1) < SNAP_M) clipped.u1 = middleU;
    if (Math.abs(wing.u0 - body.u0) < SNAP_M) clipped.u0 = middleU;
  }
  return toPart(clipped, isAcross ? !isBodyAlongU : isBodyAlongU, true, frame);
}

function toPart({ u0, u1, v0, v1 }: Span, isAlongU: boolean, isWing: boolean, { cos, sin }: Frame): RoofPart {
  const [u, v] = [(u0 + u1) / 2, (v0 + v1) / 2];
  const [halfU, halfV] = [(u1 - u0) / 2, (v1 - v0) / 2];
  return {
    centre: { x: u * cos - v * sin, z: u * sin + v * cos },
    along: isAlongU ? { x: cos, z: sin } : { x: -sin, z: cos },
    halfLength: isAlongU ? halfU : halfV,
    halfWidth: isAlongU ? halfV : halfU,
    isWing,
  };
}

function sizeOf({ u0, u1, v0, v1 }: Span): number {
  return (u1 - u0) * (v1 - v0);
}
