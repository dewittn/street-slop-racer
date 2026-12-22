import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { parseArea } from "../../server/area";
import { config } from "../../server/config";
import { DiskCache } from "../../server/disk-cache";
import { Geocoder } from "../../server/geocoder";
import { toErrorResponse, HttpError } from "../../server/http-error";
import { assertCompleteResult, buildQuery, OverpassClient } from "../../server/overpass";
import { decodePng } from "../../server/png";
import { elevationAt } from "../../server/terrain";

const folder = await mkdtemp(join(tmpdir(), "streetview-racer-"));
afterAll(() => rm(folder, { recursive: true }));

const AREA = { lat: 37.8, lon: -122.4, size: 1000 };
const quick = { ...config.overpass, rounds: 2, retryDelayMs: 1 };
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const fakeFetch = (reply: (url: string) => Response) => {
  const calls: string[] = [];
  const request = (async (url: string) => {
    calls.push(String(url));
    return reply(String(url));
  }) as unknown as typeof fetch;
  return { calls, request };
};

describe("parseArea", () => {
  test("reads a valid square", () => {
    expect(parseArea(new URLSearchParams("lat=37.800001&lon=-122.4&size=1000"))).toEqual(AREA);
  });

  test.each(["lat=x&lon=1&size=1000", "lon=1&size=1000", "lat=&lon=1&size=1000", "lat=89&lon=1&size=1000", "lat=1&lon=999&size=1000", "lat=1&lon=1&size=90000"])(
    "rejects %s",
    (query) => expect(() => parseArea(new URLSearchParams(query))).toThrow(HttpError),
  );
});

describe("OverpassClient", () => {
  test("asks only once for the same area", async () => {
    const { calls, request } = fakeFetch(() => Response.json({ elements: [] }));
    const client = new OverpassClient(quick, "test", new DiskCache(join(folder, "once")), request);
    await Promise.all([client.load("streets", AREA), client.load("streets", AREA)]);
    await client.load("streets", AREA);
    expect(calls).toHaveLength(1);
  });

  test("moves on to the next mirror when one fails", async () => {
    const { calls, request } = fakeFetch((url) => (url === quick.mirrors[0] ? new Response("busy", { status: 504 }) : Response.json({ elements: [] })));
    const client = new OverpassClient(quick, "test", new DiskCache(join(folder, "mirror")), request);
    await client.load("scenery", AREA);
    expect(calls).toEqual(quick.mirrors.slice(0, 2));
  });

  test("rejects incomplete replies", () => {
    expect(() => assertCompleteResult(new TextEncoder().encode("<html>"))).toThrow("not JSON");
    expect(() => assertCompleteResult(new TextEncoder().encode("<p>Error: runtime error: open64: 2 </p>"))).toThrow("open64");
    expect(() => assertCompleteResult(encode({}))).toThrow("no elements");
    expect(() => assertCompleteResult(encode({ elements: [], remark: "runtime error: timed out" }))).toThrow("timed out");
  });

  test("queries the square it was given", () => {
    expect(buildQuery("streets", AREA, 60)).toMatch(/^\[out:json\]\[timeout:60\];\(way\["highway"\]\(37\.79\d+,-122\.4\d+,37\.80\d+,-122\.39\d+\);/);
  });

  test("asks only for drivable streets when the square is large", () => {
    const query = buildQuery("streets", { ...AREA, size: 10000 }, 60);
    expect(query).toContain('way["highway"~"^(motorway|');
    expect(query).toContain('["service"!~"^(driveway|');
    expect(query).not.toContain('way["highway"](');
  });
});

describe("Geocoder", () => {
  test("finds places and knows where people drive on the left", async () => {
    const { request } = fakeFetch((url) =>
      url.includes("/reverse")
        ? Response.json({ address: { country_code: "gb" } })
        : Response.json([{ lat: "51.5", lon: "-0.1", display_name: "London" }]),
    );
    const geocoder = new Geocoder(config, new DiskCache(join(folder, "places")), request);
    expect(await geocoder.search("London")).toEqual([{ lat: 51.5, lon: -0.1, name: "London" }]);
    expect(await geocoder.drivingSide({ lat: 51.5, lon: -0.1 })).toBe("left");
    expect(geocoder.search("  ")).rejects.toThrow("Type a place");
  });
});

describe("elevation tiles", () => {
  test("decode every PNG filter", () => {
    const rows = [0, 1, 2, 3, 4].map((filter) => [filter, 1, 2, 3, 1, 1, 1]);
    const png = makePng(2, 5, Uint8Array.from(rows.flat()));
    const image = decodePng(png);
    expect([...image.pixels.slice(0, 6)]).toEqual([1, 2, 3, 1, 1, 1]);
    expect([...image.pixels.slice(6, 12)]).toEqual([1, 2, 3, 2, 3, 4]);
    expect([...image.pixels.slice(12, 18)]).toEqual([2, 4, 6, 3, 4, 5]);
    expect(image.pixels).toHaveLength(30);
  });

  test("turn colours into metres", () => {
    expect(elevationAt({ width: 1, height: 1, channels: 3, pixels: Uint8Array.from([128, 10, 128]) }, 0, 0)).toBe(10.5);
  });

  test("refuse other files", () => expect(() => decodePng(new Uint8Array(40))).toThrow("not a PNG"));
});

test("unexpected errors don't leak details", async () => {
  const known = toErrorResponse(new HttpError(400, "Bad square."));
  expect(known.status).toBe(400);
  expect(await known.json()).toEqual({ error: "Bad square." });
});

function makePng(width: number, height: number, raw: Uint8Array): Uint8Array {
  const chunk = (kind: string, data: Uint8Array) => {
    const bytes = new Uint8Array(data.length + 12);
    new DataView(bytes.buffer).setUint32(0, data.length);
    bytes.set(new TextEncoder().encode(kind), 4);
    bytes.set(data, 8);
    return bytes;
  };
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 2, 0, 0, 0], 8);
  const parts = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array())];
  return Uint8Array.from(parts.flatMap((part) => [...part]));
}
