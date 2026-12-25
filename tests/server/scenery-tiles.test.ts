import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PbfWriter } from "pbf";
import { pickAreaName, readPlaceLabels } from "../../server/area-name";
import { clipRing } from "../../server/clip-ring";
import { config } from "../../server/config";
import { loadDetailedScenery } from "../../server/detailed-scenery";
import { DiskCache } from "../../server/disk-cache";
import { SceneryTiles } from "../../server/scenery-tiles";
import { fitBuilding, readTile, readZones } from "../../server/tile-scenery";
import { Projection, toTilePosition } from "../../src/geo/projection";
import { buildBuildings } from "../../src/world/buildings";
import { buildLandscape } from "../../src/world/landscape";

const folder = await mkdtemp(join(tmpdir(), "streetview-racer-tiles-"));
afterAll(() => rm(folder, { recursive: true }));

const EXTENT = 4096;
const PLACE = { x: 2621, y: 6332, zoom: 14 };
const AREA = { lat: 37.7749, lon: -122.4194, size: 4000 };

const square = (left: number, top = 100, size = 40) => [
  { x: left, y: top },
  { x: left + size, y: top },
  { x: left + size, y: top + size },
  { x: left, y: top + size },
];

describe("fitBuilding", () => {
  test("a building across two tiles is kept by exactly one of them", () => {
    const here = fitBuilding([square(EXTENT - 10)], EXTENT);
    const nextDoor = fitBuilding([square(-10)], EXTENT);
    expect(here).toHaveLength(0);
    expect(nextDoor).toEqual([[square(-10)]]);
  });

  test("a building too long for either tile is cut at the border", () => {
    const long = [{ x: 3900, y: 100 }, { x: EXTENT + 64, y: 100 }, { x: EXTENT + 64, y: 200 }, { x: 3900, y: 200 }];
    const [[kept]] = fitBuilding([long], EXTENT);
    expect(Math.max(...kept.map(({ x }) => x))).toBe(EXTENT);
  });

  test("a building the next tile has whole is left to it", () => {
    const sliver = [{ x: EXTENT - 20, y: 100 }, { x: EXTENT + 64, y: 100 }, { x: EXTENT + 64, y: 200 }, { x: EXTENT - 20, y: 200 }];
    expect(fitBuilding([sliver], EXTENT)).toHaveLength(0);
  });
});

test("clipRing drops what lies outside", () => {
  expect(clipRing(square(5000, 5000), EXTENT)).toHaveLength(0);
  expect(clipRing(square(10, 10), EXTENT)).toEqual(square(10, 10));
});

describe("readTile", () => {
  const layers: Record<string, Feature[]> = {
    building: [
      { tags: { render_height: 21, render_min_height: 0 }, rings: [square(100), square(300)] },
      { tags: { render_height: 5, render_min_height: 0 }, rings: [square(500)] },
      { tags: { render_height: 60, render_min_height: 0, hide_3d: true }, rings: [square(700)] },
    ],
    water: [
      { tags: { class: "lake" }, rings: [square(1000, 1000, 400)] },
      { tags: { class: "ocean" }, rings: [square(3000, 3000, 900)] },
      { tags: { class: "swimming_pool" }, rings: [square(2000)] },
    ],
    landuse: [
      { tags: { class: "industrial" }, rings: [square(1500, 1500, 300)] },
      { tags: { class: "suburb" }, rings: [square(0, 0, EXTENT)] },
      { tags: { class: "cemetery" }, rings: [square(200, 2500, 300)] },
    ],
    landcover: [
      { tags: { class: "grass", subclass: "park" }, rings: [square(600, 2500, 300)] },
      { tags: { class: "grass", subclass: "scrub" }, rings: [square(1000, 2500, 300)] },
      { tags: { class: "wetland", subclass: "saltmarsh" }, rings: [square(1400, 2500, 300)] },
      { tags: { class: "ice", subclass: "glacier" }, rings: [square(1800, 2500, 300)] },
    ],
  };
  const { x, y, zoom } = PLACE;
  const scale = 2 ** zoom;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / scale))) * 180) / Math.PI;
  const area = { lat, lon: ((x + 0.5) / scale) * 360 - 180, size: 2000 };
  const data = { elements: readTile(encodeTile(layers), PLACE) };

  test("gives the game the buildings it needs, at the right place and height", () => {
    const buildings = buildBuildings(data, area);
    expect(buildings).toHaveLength(3);
    expect(buildings.filter(({ height }) => height === 21)).toHaveLength(2);
    const expected = new Projection(area).toLocal({ lat, lon: ((x + 120 / EXTENT) / scale) * 360 - 180 });
    expect(Math.min(...buildings.map(({ center }) => Math.abs(center.x - expected.x)))).toBeLessThan(0.3);
    expect(new Set(buildings.map(({ id }) => id)).size).toBe(3);
  });

  test("reads zones, alone or with the rest", () => {
    const landuses = (elements: typeof data.elements) => elements.flatMap(({ tags }) => tags?.landuse ?? []);
    expect(landuses(data.elements)).toEqual(["industrial", "cemetery"]);
    expect(readZones(encodeTile(layers), PLACE)).toHaveLength(1);
    expect(readZones(encodeTile({ building: layers.building }), PLACE)).toHaveLength(0);
  });

  test("knows lakes from the sea", () => {
    const { surfaces, hasCoastline } = buildLandscape(data, area);
    expect(hasCoastline).toBe(true);
    expect(surfaces.filter(({ kind }) => kind === "water")).toHaveLength(1);
  });

  test("reads footpaths and car parks, but no streets, bridges or tunnels", () => {
    const roads: Record<string, string>[] = [
      { class: "path", subclass: "footway", surface: "unpaved" },
      { class: "service", service: "parking_aisle" },
      { class: "path", subclass: "steps", brunnel: "tunnel" },
      { class: "minor" },
      { class: "service" },
    ];
    const transportation = roads.map((tags) => ({ tags, rings: [square(900)] }));
    const elements = readTile(encodeTile({ transportation }), PLACE);
    expect(elements.map(({ tags }) => tags)).toEqual([
      { highway: "footway", surface: "unpaved" },
      { highway: "service", service: "parking_aisle" },
    ]);
  });

  test("keeps each kind of green apart", () => {
    const greens = buildLandscape(data, area).surfaces.map(({ kind }) => kind).filter((kind) => kind !== "water");
    expect(greens).toEqual(["park", "scrub", "meadow", "park"]);
  });
});

test("SceneryTiles downloads each tile once and looks up the current map version", async () => {
  const calls: string[] = [];
  const request = (async (url: string) => {
    calls.push(url);
    if (url === config.sceneryTiles.indexUrl) return Response.json({ tiles: ["https://tiles.test/v9/{z}/{x}/{y}.pbf"] });
    return new Response(encodeTile({ building: [{ tags: { render_height: 9 }, rings: [square(100)] }] }).slice());
  }) as unknown as typeof fetch;
  const tiles = new SceneryTiles(config.sceneryTiles, "test", new DiskCache(folder), request);
  const { elements } = await tiles.load(AREA);
  await tiles.load(AREA);
  expect(new Set(calls).size).toBe(calls.length);
  expect(elements).toHaveLength(calls.length - 1);
  const { x, y } = toTilePosition(AREA, 14);
  expect(calls).toContain(`https://tiles.test/v9/14/${Math.floor(x)}/${Math.floor(y)}.pbf`);
});

describe("scenery for small squares", () => {
  const overpass = { load: async () => new TextEncoder().encode('{"elements":[{"type":"node","id":1,"lat":0,"lon":0}]}') };

  test("has the zones from the tiles added", async () => {
    const tiles = { loadZones: async () => readZones(encodeTile({ landuse: [{ tags: { class: "retail" }, rings: [square(100)] }] }), PLACE) };
    const { elements } = await loadDetailedScenery(AREA, overpass, tiles);
    expect(elements.map(({ type }) => type)).toEqual(["node", "way"]);
  });

  test("still loads when the tiles don't", async () => {
    const { elements } = await loadDetailedScenery(AREA, overpass, { loadZones: () => Promise.reject(new Error("offline")) });
    expect(elements).toHaveLength(1);
  });
});

describe("naming an area", () => {
  const at = (kind: string, name: string, north: number) => ({ kind, name, ...new Projection(AREA).toLatLon({ x: 0, z: -north }) });
  const small = { ...AREA, size: 1200 };
  const large = { ...AREA, size: 10_000 };

  test("reads the labels of a tile, in letters most players can read", () => {
    const label = (tags: Record<string, string>) => ({ tags, rings: [[{ x: EXTENT / 2, y: EXTENT / 2 }]] });
    const data = encodeTile({
      place: [label({ class: "quarter", name: "銀座", "name:en": "Ginza" }), label({ class: "suburb", name: "Mönchengladbach-Süd", "name:en": "South" })],
    });
    const labels = readPlaceLabels(data, PLACE);
    expect(labels.map(({ name, kind }) => [kind, name])).toEqual([["quarter", "Ginza"], ["suburb", "Mönchengladbach-Süd"]]);
    const { x, y } = toTilePosition(labels[0], PLACE.zoom);
    expect([x, y]).toEqual([expect.closeTo(PLACE.x + 0.5, 3), expect.closeTo(PLACE.y + 0.5, 3)]);
  });

  test("a tile without places has no labels", () => {
    expect(readPlaceLabels(encodeTile({ water: [] }), PLACE)).toEqual([]);
  });

  test("a small square is called after the part of town in its middle", () => {
    const labels = [at("city", "San Francisco", 0), at("neighbourhood", "Russian Hill", 200), at("neighbourhood", "Nob Hill", 700)];
    expect(pickAreaName(labels, small)).toBe("Russian Hill");
  });

  test("a large square is called after the city", () => {
    const labels = [at("neighbourhood", "Russian Hill", 0), at("suburb", "Mission", 500), at("city", "San Francisco", 4000)];
    expect(pickAreaName(labels, large)).toBe("San Francisco");
  });

  test("places far outside the square, countries and blank names don't count", () => {
    const labels = [at("quarter", "Far Away", 1500), at("country", "Monaco", 0), at("quarter", "", 0)];
    expect(pickAreaName(labels, small)).toBeUndefined();
  });
});

type Feature = { tags: Record<string, string | number | boolean>; rings: { x: number; y: number }[][] };

function encodeTile(layers: Record<string, Feature[]>): Uint8Array {
  const pbf = new PbfWriter();
  for (const [name, features] of Object.entries(layers)) pbf.writeMessage(3, writeLayer, { name, features });
  return pbf.finish();
}

function writeLayer({ name, features }: { name: string; features: Feature[] }, pbf: PbfWriter): void {
  pbf.writeVarintField(15, 2);
  pbf.writeStringField(1, name);
  pbf.writeVarintField(5, EXTENT);
  const keys = [...new Set(features.flatMap(({ tags }) => Object.keys(tags)))];
  const values = features.flatMap(({ tags }) => Object.values(tags));
  let used = 0;
  for (const { tags, rings } of features) {
    const pairs = Object.keys(tags).flatMap((key) => [keys.indexOf(key), used++]);
    pbf.writeMessage(2, writeFeature, { pairs, commands: rings.length ? toCommands(rings) : [] });
  }
  for (const key of keys) pbf.writeStringField(3, key);
  for (const value of values) pbf.writeMessage(4, writeValue, value);
}

function writeFeature({ pairs, commands }: { pairs: number[]; commands: number[] }, pbf: PbfWriter): void {
  pbf.writePackedVarint(2, pairs);
  pbf.writeVarintField(3, 3);
  pbf.writePackedVarint(4, commands);
}

function writeValue(value: string | number | boolean, pbf: PbfWriter): void {
  if (typeof value === "string") pbf.writeStringField(1, value);
  else if (typeof value === "boolean") pbf.writeBooleanField(7, value);
  else pbf.writeVarintField(5, value);
}

function toCommands(rings: { x: number; y: number }[][]): number[] {
  const zigzag = (value: number) => (value << 1) ^ (value >> 31);
  const at = { x: 0, y: 0 };
  const move = (point: { x: number; y: number }) => {
    const step = [zigzag(point.x - at.x), zigzag(point.y - at.y)];
    Object.assign(at, point);
    return step;
  };
  const outline = (rest: { x: number; y: number }[]) => (rest.length ? [(rest.length << 3) | 2, ...rest.flatMap(move), (1 << 3) | 7] : []);
  return rings.flatMap(([first, ...rest]) => [(1 << 3) | 1, ...move(first), ...outline(rest)]);
}
