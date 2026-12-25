import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import services from "../../config/services.json";
import type { Polygon } from "../../src/geo/polygon";
import { DiskCache } from "../../server/disk-cache";
import { TerrainClient } from "../../server/terrain";
import { makePng } from "./png-maker";

const AREA = { lat: 37.8, lon: -122.4, size: 400 };
const settings = { ...services.terrain, marginM: 100, survey: { ...services.terrain.survey, patienceMs: 2000 } };
const folder = await mkdtemp(join(tmpdir(), "streetview-racer-"));
let caches = 0;
afterAll(() => rm(folder, { recursive: true }));

function tileOf(size: number, heightAt: (x: number, y: number) => number): Uint8Array<ArrayBuffer> {
  const rows = Array.from({ length: size }, (_, y) => [0, ...Array.from({ length: size }, (_, x) => colourOf(heightAt(x, y))).flat()]);
  return new Uint8Array(makePng(size, size, Uint8Array.from(rows.flat())));
}

function colourOf(height: number): number[] {
  const value = height + 32768;
  return [Math.floor(value / 256), Math.floor(value) % 256, Math.floor((value % 1) * 256)];
}

const bumpy = new Uint8Array(await new Bun.Image(tileOf(512, (x) => 50 + (Math.floor(x / 8) % 2) * 4)).webp({ lossless: true }).bytes());
const plain = tileOf(256, () => 20);

function groundWhere(finest: number, { isDown = false, sea = [] as Polygon[] } = {}) {
  const asked: string[] = [];
  const request = ((url: string) => {
    asked.push(url);
    if (url.endsWith(".png")) return Promise.resolve(new Response(plain));
    if (isDown) return Promise.resolve(new Response("", { status: 503 }));
    const zoom = Number(new URL(url).pathname.split("/")[1]);
    return Promise.resolve(zoom > finest ? new Response("", { status: 404 }) : new Response(bumpy));
  }) as unknown as typeof fetch;
  return { asked, client: new TerrainClient(settings, { userAgent: "test", cache: new DiskCache(join(folder, String(caches++))), request }, () => Promise.resolve(sea)) };
}

const rangeOf = (heights: Float32Array) => Math.max(...heights) - Math.min(...heights);

describe("the ground of a place", () => {
  test("keeps every bump where a survey knows it well", async () => {
    const { shape, elevations, ...kind } = await groundWhere(14).client.loadGrid(AREA);
    expect(kind).toMatchObject({ isFine: true, isSurveyed: true });
    expect(elevations).toHaveLength(shape.cells ** 2);
    expect(rangeOf(elevations)).toBeCloseTo(4, 1);
  });

  test("comes from the next larger tile where the finest is missing", async () => {
    const { client, asked } = groundWhere(13);
    expect(await client.loadGrid(AREA)).toMatchObject({ isFine: true, isSurveyed: true });
    expect(new Set(asked).size).toBe(asked.length);
  });

  test("comes from the usual tiles where no survey knows more", async () => {
    const { elevations, ...kind } = await groundWhere(12).client.loadGrid(AREA);
    expect(kind).toMatchObject({ isFine: false, isSurveyed: true, base: 20 });
    expect(rangeOf(elevations)).toBe(0);
  });

  test("lies under the sea where the map has one, however flat the survey draws it", async () => {
    const harbour = { ring: [{ x: 50, z: -400 }, { x: 400, z: -400 }, { x: 400, z: 400 }, { x: 50, z: 400 }], holes: [] };
    const { elevations, shape } = await groundWhere(14, { sea: [harbour] }).client.loadGrid(AREA);
    const middle = Math.floor(shape.cells / 2) * shape.cells;
    expect(elevations[middle + shape.cells - 5]).toBe(-3);
    expect(elevations[middle + 5]).toBeGreaterThanOrEqual(50);
  });

  test("falls back when the survey is down, unless the race needs it", async () => {
    const { client } = groundWhere(14, { isDown: true });
    expect(await client.loadGrid(AREA)).toMatchObject({ isFine: false, isSurveyed: false });
    expect(client.loadGrid(AREA, ["ground"])).rejects.toThrow("503");
  });

  test("is the plain one for a race without the survey", async () => {
    const { client, asked } = groundWhere(14);
    expect(await client.loadGrid(AREA, ["trees"])).toMatchObject({ isFine: false, isSurveyed: false });
    expect(asked.filter((url) => url.endsWith(".webp"))).toEqual([]);
  });
});
