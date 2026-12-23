import { projectOnSegment } from "./polyline";
import type { Point } from "./projection";

export function simplified(points: readonly Point[], tolerance: number): Point[] {
  const kept = new Uint8Array(points.length);
  kept[0] = kept[points.length - 1] = 1;
  const spans: [number, number][] = [[0, points.length - 1]];
  for (let span = spans.pop(); span; span = spans.pop()) {
    const [first, last] = span;
    const { index, gap } = furthestFrom(points, first, last);
    if (gap <= tolerance) continue;
    kept[index] = 1;
    spans.push([first, index], [index, last]);
  }
  return points.filter((_, i) => kept[i] === 1);
}

function furthestFrom(points: readonly Point[], first: number, last: number): { index: number; gap: number } {
  let furthest = { index: first, gap: 0 };
  for (let i = first + 1; i < last; i++) {
    const gap = Math.sqrt(projectOnSegment(points[i], points[first], points[last]).distanceSquared);
    if (gap > furthest.gap) furthest = { index: i, gap };
  }
  return furthest;
}
