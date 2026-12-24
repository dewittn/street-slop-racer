export type Spread = { median: number; p95: number; worst: number };
export type DrawCount = { calls: number; triangles: number };
export type SceneReport = {
  name: string;
  frame: Spread;
  simulation: Spread;
  page: Spread;
  graphicsWait: Spread;
  draws: DrawCount;
  raceState: string;
};
export type BenchReport = { graphics: string; pixels: string; scenes: SceneReport[] };

export function spreadOf(samples: readonly number[]): Spread {
  if (samples.length === 0) throw new Error("There are no frames to sum up.");
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (share: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
  return { median: at(0.5), p95: at(0.95), worst: sorted[sorted.length - 1] };
}
