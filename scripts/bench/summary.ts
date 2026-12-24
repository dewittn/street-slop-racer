import type { SceneReport } from "../../src/bench/report";
import { changedShare } from "./picture-diff";
import type { BenchResult } from "./server";

type Row = Record<string, string>;

export function rowsFor(result: BenchResult): Row[] {
  return result.report.scenes.map(({ name, frame, simulation, page, graphicsWait, draws }) => ({
    scene: name,
    "frame median": inMs(frame.median),
    p95: inMs(frame.p95),
    worst: inMs(frame.worst),
    "simulation median": inMs(simulation.median),
    "page median": inMs(page.median),
    "graphics wait": inMs(graphicsWait.median),
    "draw calls": String(draws.calls),
    triangles: `${(draws.triangles / 1e6).toFixed(2)}M`,
  }));
}

export function compareWith(baseline: BenchResult, result: BenchResult, sameWithin: number): Row[] {
  if (baseline.report.graphics !== result.report.graphics) throw new Error(`The baseline was measured on ${baseline.report.graphics}.`);
  return result.report.scenes.map((scene): Row => {
    const before = baseline.report.scenes.find(({ name }) => name === scene.name);
    if (!before) return { scene: scene.name, "p95 change": "not in the baseline" };
    const pictures = [baseline.pictures.get(scene.name), result.pictures.get(scene.name)];
    return {
      scene: scene.name,
      ...changesBetween(before, scene),
      "same race": before.raceState === scene.raceState ? "yes" : "NO",
      "picture changed": pictures[0] && pictures[1] ? `${(changedShare(pictures[0], pictures[1], sameWithin) * 100).toFixed(2)}%` : "no picture",
    };
  });
}

function changesBetween(before: SceneReport, after: SceneReport): Row {
  return {
    "median before": inMs(before.frame.median),
    "median now": inMs(after.frame.median),
    "median change": changeOf(before.frame.median, after.frame.median),
    "p95 before": inMs(before.frame.p95),
    "p95 now": inMs(after.frame.p95),
    "p95 change": changeOf(before.frame.p95, after.frame.p95),
  };
}

function changeOf(before: number, after: number): string {
  const percent = (after / before - 1) * 100;
  return `${percent > 0 ? "+" : ""}${percent.toFixed(1)}%`;
}

function inMs(milliseconds: number): string {
  return `${milliseconds.toFixed(1)} ms`;
}
