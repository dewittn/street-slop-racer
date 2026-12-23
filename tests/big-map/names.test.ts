import { beforeAll, describe, expect, test } from "bun:test";
import settings from "../../config/big-map.json";
import { FreeSpace } from "../../src/ui/big-map/free-space";
import { MapView } from "../../src/ui/big-map/map-view";
import { layOutNames, type NamePlate } from "../../src/ui/big-map/name-layout";
import { joinNamedStreets, type NameRun } from "../../src/ui/big-map/name-runs";
import type { RoadNetwork } from "../../src/world/road-network";
import { cityOfBlocks } from "../flat-blocks";
import { loadRussianHillNetwork } from "../russian-hill";

const SIZE = { width: 1440, height: 900 };
const measure = (text: string, fontPx: number) => text.length * fontPx * 0.55;
let hill: RoadNetwork;
let runs: NameRun[];

beforeAll(async () => {
  hill = await loadRussianHillNetwork();
  runs = joinNamedStreets(hill);
});

function lay(scale: number, wanted: string[] = [], space = new FreeSpace()): NamePlate[] {
  const view = new MapView(hill.half);
  Object.assign(view, { size: SIZE, scale });
  return layOutNames(runs, { view, space, wanted, measure });
}

function cornersOf({ x, z, angle, width, height }: NamePlate) {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: x + (cos * i * width - sin * j * height) / 2, z: z + (sin * i * width + cos * j * height) / 2 }));
}

function isApart(a: NamePlate, b: NamePlate): boolean {
  return [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2].some((angle) => {
    const [first, second] = [a, b].map((plate) => cornersOf(plate).map(({ x, z }) => x * Math.cos(angle) + z * Math.sin(angle)));
    return Math.max(...first) <= Math.min(...second) || Math.max(...second) <= Math.min(...first);
  });
}

describe("street names", () => {
  test("a street in several pieces has one name along all of it", () => {
    const joined = joinNamedStreets(cityOfBlocks().network);
    expect(joined).toHaveLength(10);
    for (const { line } of joined) expect(line.length).toBeCloseTo(400, 0);
  });

  test("big streets come first", () => {
    const first = joinNamedStreets(cityOfBlocks((name) => (name === "Column 3" ? { highway: "primary" } : undefined)).network)[0];
    expect(first).toMatchObject({ name: "Column 3", street: "main" });
  });
});

describe("names on the map", () => {
  test("never overlap, at any zoom", () => {
    for (const scale of [0.35, 0.7, 1.2, 1.8]) {
      const plates = lay(scale);
      expect(plates.length).toBeGreaterThan(8);
      plates.forEach((plate, i) => expect(plates.slice(i + 1).filter((other) => !isApart(plate, other)).map(({ text }) => `${plate.text} on ${text}`)).toEqual([]));
    }
  });

  test("stay on the screen, read left to right, and don't repeat close by", () => {
    const plates = lay(1.2);
    for (const { x, z, angle } of plates) {
      expect(Math.abs(angle)).toBeLessThanOrEqual(Math.PI / 2);
      expect(x > 0 && x < SIZE.width && z > 0 && z < SIZE.height).toBe(true);
    }
    const isClose = (a: NamePlate, b: NamePlate) => a.text === b.text && Math.hypot(a.x - b.x, a.z - b.z) < settings.names.repeatPx;
    expect(plates.some((plate, i) => plates.slice(i + 1).some((other) => isClose(plate, other)))).toBe(false);
  });

  test("the streets of the next corner come first and stand out", () => {
    const name = runs.findLast(({ line }) => line.length > 400)!.name;
    const [first] = lay(0.7, [name]);
    expect(first).toMatchObject({ look: "wanted", fontPx: settings.names.wantedFontPx });
  });

  test("keep clear of panels and marks", () => {
    const panel = { minX: 300, maxX: 1100, minZ: 400, maxZ: 460 };
    const isUnder = ({ x, z }: NamePlate) => x > panel.minX && x < panel.maxX && z > panel.minZ && z < panel.maxZ;
    const space = new FreeSpace();
    space.blockBox(panel);
    expect(lay(0.7).some(isUnder)).toBe(true);
    expect(lay(0.7, [], space).some(isUnder)).toBe(false);
  });
});
