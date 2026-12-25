import { fromUrl } from "geotiff";
import { boundsOf, Projection, type Area } from "../../src/geo/projection";
import type { ServiceConfig } from "../config";
import { HttpError } from "../http-error";
import type { HeightGridHeader } from "../terrain";
import { greenByte, UNKNOWN_GREEN } from "./green-scale";
import { toUtm } from "./utm";

type Settings = ServiceConfig["greenness"]["satellite"];
type Scene = {
  assets: Record<"red" | "nir", { href: string }>;
  properties: { "proj:epsg"?: number; "proj:code"?: string; "earthsearch:boa_offset_applied"?: boolean };
};
type Band = { left: number; top: number; pixelM: number; width: number; height: number; values: ArrayLike<number> };

const TROPIC_DEGREES = 23.5;
const OFFSET = 1000;
const EDGE_PIXELS = 2;

export async function satelliteGreen(area: Area, grid: HeightGridHeader, settings: Settings, userAgent: string): Promise<Uint8Array> {
  const scenes = await findScenes(area, settings, userAgent);
  const green = new Uint8Array(grid.cells ** 2);
  for (const scene of scenes) {
    await paintScene(green, area, grid, scene, settings, userAgent);
    if (!green.includes(UNKNOWN_GREEN)) break;
  }
  return green;
}

async function findScenes(area: Area, settings: Settings, userAgent: string): Promise<Scene[]> {
  const { south, west, north, east } = boundsOf(area);
  const response = await fetch(settings.searchUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": userAgent },
    signal: AbortSignal.timeout(settings.requestTimeoutMs),
    body: JSON.stringify({
      collections: [settings.collection],
      bbox: [west, south, east, north],
      datetime: growingSeason(area.lat, new Date().getUTCFullYear() - 1),
      query: { "eo:cloud_cover": { lt: settings.mostCloud }, "s2:nodata_pixel_percentage": { lt: 30 } },
      sortby: [{ field: "properties.eo:cloud_cover", direction: "asc" }],
      limit: settings.scenes,
    }),
  });
  if (!response.ok) throw new HttpError(502, `The satellite search replied with HTTP ${response.status}.`);
  const { features } = (await response.json()) as { features: Scene[] };
  if (features.length === 0) throw new Error("no clear satellite image was found");
  return features;
}

export function growingSeason(lat: number, year: number): string {
  if (Math.abs(lat) < TROPIC_DEGREES) return `${year}-01-01T00:00:00Z/${year}-12-31T00:00:00Z`;
  return lat > 0 ? `${year}-05-20T00:00:00Z/${year}-09-10T00:00:00Z` : `${year - 1}-11-20T00:00:00Z/${year}-03-10T00:00:00Z`;
}

async function paintScene(green: Uint8Array, area: Area, grid: HeightGridHeader, scene: Scene, settings: Settings, userAgent: string): Promise<void> {
  const { properties, assets } = scene;
  const epsg = properties["proj:epsg"] ?? Number(properties["proj:code"]?.split(":")[1]);
  const offset = properties["earthsearch:boa_offset_applied"] === false ? OFFSET : 0;
  const projection = new Projection(area);
  const placeOf = (column: number, row: number) =>
    toUtm(projection.toLatLon({ x: column * grid.cellSize - grid.half, z: row * grid.cellSize - grid.half }), epsg);
  const corners = [0, grid.cells - 1].flatMap((column) => [0, grid.cells - 1].map((row) => placeOf(column, row)));
  const read = (url: string) => readBand(url, corners, settings.requestTimeoutMs, userAgent);
  const [red, infrared] = await Promise.all([read(assets.red.href), read(assets.nir.href)]);
  for (let i = 0; i < green.length; i++) {
    if (green[i] !== UNKNOWN_GREEN) continue;
    const { east, north } = placeOf(i % grid.cells, Math.floor(i / grid.cells));
    const [r, n] = [valueAt(red, east, north), valueAt(infrared, east, north)];
    green[i] = r > 0 && n > 0 ? greenByte(Math.max(1, n - offset), Math.max(1, r - offset)) : UNKNOWN_GREEN;
  }
}

async function readBand(url: string, corners: readonly { east: number; north: number }[], timeoutMs: number, userAgent: string): Promise<Band> {
  const signal = AbortSignal.timeout(timeoutMs);
  const image = await (await fromUrl(url, { headers: { "User-Agent": userAgent } }, signal)).getImage();
  const [originX, originY] = image.getOrigin();
  const [pixelM] = image.getResolution();
  const columns = corners.map(({ east }) => (east - originX) / pixelM);
  const rows = corners.map(({ north }) => (originY - north) / pixelM);
  const [left, top] = [Math.floor(Math.min(...columns)) - EDGE_PIXELS, Math.floor(Math.min(...rows)) - EDGE_PIXELS];
  const [right, bottom] = [Math.ceil(Math.max(...columns)) + EDGE_PIXELS, Math.ceil(Math.max(...rows)) + EDGE_PIXELS];
  const values = (await image.readRasters({ window: [left, top, right, bottom], interleave: true, fillValue: 0, signal })) as unknown as ArrayLike<number>;
  return { left: originX + left * pixelM, top: originY - top * pixelM, pixelM, width: right - left, height: bottom - top, values };
}

function valueAt({ left, top, pixelM, width, height, values }: Band, east: number, north: number): number {
  const [x, y] = [(east - left) / pixelM - 0.5, (top - north) / pixelM - 0.5];
  const [column, row] = [Math.floor(x), Math.floor(y)];
  if (column < 0 || row < 0 || column >= width - 1 || row >= height - 1) return 0;
  const at = row * width + column;
  const [a, b, c, d] = [values[at], values[at + 1], values[at + width], values[at + width + 1]];
  if (a === 0 || b === 0 || c === 0 || d === 0) return 0;
  const [right, down] = [x - column, y - row];
  return (a * (1 - right) + b * right) * (1 - down) + (c * (1 - right) + d * right) * down;
}
