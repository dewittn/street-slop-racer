import { expect, test } from "bun:test";
import { deflateSync } from "node:zlib";
import { changedShare } from "../../scripts/bench/picture-diff";
import type { BenchResult } from "../../scripts/bench/server";
import { compareWith, rowsFor } from "../../scripts/bench/summary";

const SAME_WITHIN = 2;

function chunk(kind: string, data: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  return Buffer.concat([length, Buffer.from(kind), data, Buffer.alloc(4)]);
}

function picture(shades: readonly number[]): Uint8Array {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(shades.length, 0);
  header.writeUInt32BE(1, 4);
  header.set([8, 6], 8);
  const row = Buffer.from([0, ...shades.flatMap((shade) => [shade, shade, shade, 255])]);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([signature, chunk("IHDR", header), chunk("IDAT", deflateSync(row)), chunk("IEND", Buffer.alloc(0))]);
}

function resultWith({ p95 = 20, raceState = "a", shades = [10, 10, 10, 10], graphics = "chip" } = {}): BenchResult {
  const spread = { median: 10, p95, worst: 30 };
  const draws = { calls: 500, triangles: 2_500_000 };
  const scene = { name: "night", frame: spread, simulation: spread, page: spread, graphicsWait: spread, draws, raceState };
  return { report: { graphics, pixels: "4x1", scenes: [scene] }, pictures: new Map([["night", picture(shades)]]) };
}

test("a summary shows times, draw calls and triangles", () => {
  expect(rowsFor(resultWith())[0]).toMatchObject({ scene: "night", p95: "20.0 ms", "draw calls": "500", triangles: "2.50M" });
});

test("a faster run of the same race shows the gain and an unchanged picture", () => {
  const [row] = compareWith(resultWith(), resultWith({ p95: 15 }), SAME_WITHIN);
  expect(row).toMatchObject({ "p95 before": "20.0 ms", "p95 now": "15.0 ms", "p95 change": "-25.0%", "same race": "yes", "picture changed": "0.00%" });
});

test("another race and another picture stand out", () => {
  const [row] = compareWith(resultWith(), resultWith({ raceState: "b", shades: [10, 12, 90, 10] }), SAME_WITHIN);
  expect(row).toMatchObject({ "same race": "NO", "picture changed": "25.00%" });
});

test("a scene the baseline doesn't have is named as such", () => {
  const baseline = resultWith();
  baseline.report.scenes = [];
  expect(compareWith(baseline, resultWith(), SAME_WITHIN)[0]).toMatchObject({ "p95 change": "not in the baseline" });
});

test("times from another graphics chip aren't compared", () => {
  expect(() => compareWith(resultWith({ graphics: "old chip" }), resultWith(), SAME_WITHIN)).toThrow("old chip");
});

test("pictures of different sizes count as fully changed", () => {
  expect(changedShare(picture([1, 1]), picture([1, 1, 1]), SAME_WITHIN)).toBe(1);
});
