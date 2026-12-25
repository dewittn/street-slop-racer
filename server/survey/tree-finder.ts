import type { ServiceConfig } from "../config";

export type CanopyImage = { width: number; height: number; metresPerPixel: number; heights: Uint8Array };
export type FoundTree = { column: number; row: number; heightM: number; crownM: number };
type Rules = Pick<ServiceConfig["canopy"], "lowestTreeM" | "leastCrownM2" | "gap" | "crownM">;
type Summit = { column: number; row: number; heightM: number; pixels: number };

const KERNEL_SUM = 16;
const NONE = -1;

export function findTrees(image: CanopyImage, rules: Rules): FoundTree[] {
  const smooth = smoothed(image);
  const summits = measureCrowns(climb(smooth, image, rules.lowestTreeM * KERNEL_SUM), smooth, image);
  const { metresPerPixel } = image;
  const [least, most] = rules.crownM;
  return thinOut(summits, metresPerPixel, rules.gap)
    .filter(({ pixels }) => pixels * metresPerPixel ** 2 >= rules.leastCrownM2)
    .map(({ column, row, heightM, pixels }) => {
      const crownM = Math.sqrt((pixels * metresPerPixel ** 2) / Math.PI);
      return { column, row, heightM, crownM: Math.min(most, Math.max(least, crownM)) };
    });
}

function smoothed({ width, height, heights }: CanopyImage): Uint16Array {
  const smooth = new Uint16Array(heights.length);
  for (let row = 1; row < height - 1; row++) {
    for (let i = row * width + 1; i < (row + 1) * width - 1; i++) {
      const [above, below] = [i - width, i + width];
      smooth[i] =
        heights[above - 1] + heights[above + 1] + heights[below - 1] + heights[below + 1] +
        2 * (heights[above] + heights[below] + heights[i - 1] + heights[i + 1]) +
        4 * heights[i];
    }
  }
  return smooth;
}

function climb(smooth: Uint16Array, { width, height }: CanopyImage, lowest: number): Int32Array {
  const uphill = new Int32Array(smooth.length).fill(NONE);
  const around = [-width - 1, -width, -width + 1, -1, 1, width - 1, width, width + 1];
  for (let row = 1; row < height - 1; row++) {
    for (let i = row * width + 1; i < (row + 1) * width - 1; i++) {
      if (smooth[i] < lowest) continue;
      uphill[i] = highestOf(smooth, i, around);
    }
  }
  return uphill;
}

function highestOf(smooth: Uint16Array, start: number, steps: readonly number[]): number {
  let best = start;
  for (const step of steps) {
    const next = start + step;
    if (smooth[next] > smooth[best] || (smooth[next] === smooth[best] && next > best)) best = next;
  }
  return best;
}

function measureCrowns(uphill: Int32Array, smooth: Uint16Array, { width }: CanopyImage): Summit[] {
  const sums = new Map<number, { pixels: number; columns: number; rows: number }>();
  for (let i = 0; i < uphill.length; i++) {
    if (uphill[i] === NONE) continue;
    const top = summitOf(uphill, i);
    const sum = sums.get(top) ?? { pixels: 0, columns: 0, rows: 0 };
    sum.pixels++;
    sum.columns += i % width;
    sum.rows += Math.floor(i / width);
    sums.set(top, sum);
  }
  return [...sums].map(([top, { pixels, columns, rows }]) => ({
    column: (columns / pixels + (top % width)) / 2,
    row: (rows / pixels + Math.floor(top / width)) / 2,
    heightM: smooth[top] / KERNEL_SUM,
    pixels,
  }));
}

function summitOf(uphill: Int32Array, start: number): number {
  let top = start;
  while (uphill[top] !== top) top = uphill[top];
  for (let i = start; i !== top; ) {
    const next = uphill[i];
    uphill[i] = top;
    i = next;
  }
  return top;
}

function thinOut(summits: Summit[], metresPerPixel: number, { baseM, perHeight }: Rules["gap"]): Summit[] {
  const tallestFirst = summits.sort((a, b) => b.heightM - a.heightM || a.row - b.row || a.column - b.column);
  const gapOf = ({ heightM }: Summit) => (baseM + heightM * perHeight) / metresPerPixel;
  const cell = Math.max(1, gapOf(tallestFirst[0] ?? { heightM: 0 } as Summit));
  const kept = new Map<string, Summit[]>();
  const result: Summit[] = [];
  for (const summit of tallestFirst) {
    const [column, row] = [Math.floor(summit.column / cell), Math.floor(summit.row / cell)];
    const parent = nearestWithin(kept, column, row, summit, gapOf(summit));
    if (parent) {
      parent.pixels += summit.pixels;
      continue;
    }
    const key = `${column},${row}`;
    kept.set(key, [...(kept.get(key) ?? []), summit]);
    result.push(summit);
  }
  return result;
}

function nearestWithin(kept: Map<string, Summit[]>, column: number, row: number, from: Summit, gap: number): Summit | undefined {
  let nearest: Summit | undefined;
  let least = gap;
  const cells = [row - 1, row, row + 1].flatMap((y) => [column - 1, column, column + 1].map((x) => `${x},${y}`));
  for (const summit of cells.flatMap((cell) => kept.get(cell) ?? [])) {
    const away = Math.hypot(summit.column - from.column, summit.row - from.row);
    if (away < least) [nearest, least] = [summit, away];
  }
  return nearest;
}
