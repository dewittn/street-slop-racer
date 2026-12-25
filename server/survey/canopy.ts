import { fromUrl } from "geotiff";
import { boundsOf, Projection, toTilePosition, widened, type Area } from "../../src/geo/projection";
import { packTrees, type SurveyedTree } from "../../src/world/tree-survey";
import { areaKey, isDetailed } from "../area";
import type { ServiceConfig } from "../config";
import { within } from "../deadline";
import type { DiskCache } from "../disk-cache";
import { toLatLon } from "../tile-scenery";
import { findTrees, type CanopyImage } from "./tree-finder";

export type CanopyWindow = { left: number; top: number; right: number; bottom: number };
export type CanopySheet = { size: number; read(window: CanopyWindow): Promise<Uint8Array> };
type CanopyConfig = Pick<ServiceConfig, "canopy" | "terrain" | "userAgent">;
export type OpenCanopy = (url: string, leastWidth: number) => Promise<CanopySheet | undefined>;

const FORMAT_VERSION = 2;
const NOT_FOUND = 404;

export class Canopy {
  readonly #settings: ServiceConfig["canopy"];
  readonly #marginM: number;
  readonly #cache: DiskCache;
  readonly #open: OpenCanopy;

  constructor({ canopy, terrain, userAgent }: CanopyConfig, cache: DiskCache, open: OpenCanopy = openerFor(canopy, userAgent)) {
    this.#settings = canopy;
    this.#marginM = terrain.marginM;
    this.#cache = cache;
    this.#open = open;
  }

  treesIn(area: Area): Promise<Uint8Array> {
    return this.#cache.getOrFetch("trees", `v${FORMAT_VERSION}:${areaKey(area)}`, async () =>
      packTrees(await within(this.#find(area), this.#settings.requestTimeoutMs, "The tree map")),
    );
  }

  async #find(area: Area): Promise<SurveyedTree[]> {
    const { zoom } = this.#settings;
    const { north, south, east, west } = boundsOf(widened(area, this.#marginM));
    const first = toTilePosition({ lat: north, lon: west }, zoom);
    const last = toTilePosition({ lat: south, lon: east }, zoom);
    const sheets: Promise<SurveyedTree[]>[] = [];
    for (let y = Math.floor(first.y); y <= Math.floor(last.y); y++) {
      for (let x = Math.floor(first.x); x <= Math.floor(last.x); x++) {
        const part = { left: Math.max(0, first.x - x), top: Math.max(0, first.y - y), right: Math.min(1, last.x - x), bottom: Math.min(1, last.y - y) };
        sheets.push(this.#findOnSheet(area, x, y, part));
      }
    }
    return (await Promise.all(sheets)).flat();
  }

  async #findOnSheet(area: Area, x: number, y: number, part: CanopyWindow): Promise<SurveyedTree[]> {
    const { zoom, tileUrl, pixelM } = this.#settings;
    const projection = new Projection(area);
    const sheetM = projection.toLocal(toLatLon(x + 1, y, 2 ** zoom)).x - projection.toLocal(toLatLon(x, y, 2 ** zoom)).x;
    const sheet = await this.#open(tileUrl.replace("{quadkey}", quadkey(x, y, zoom)), sheetM / (isDetailed(area) ? pixelM.detailed : pixelM.wide));
    if (!sheet) return [];
    const window = { left: Math.floor(part.left * sheet.size), top: Math.floor(part.top * sheet.size), right: Math.ceil(part.right * sheet.size), bottom: Math.ceil(part.bottom * sheet.size) };
    const placeOf = (column: number, row: number) =>
      projection.toLocal(toLatLon(x + (window.left + column + 0.5) / sheet.size, y + (window.top + row + 0.5) / sheet.size, 2 ** zoom));
    const image: CanopyImage = {
      width: window.right - window.left,
      height: window.bottom - window.top,
      metresPerPixel: placeOf(1, 0).x - placeOf(0, 0).x,
      heights: await sheet.read(window),
    };
    return findTrees(image, this.#settings).map(({ column, row, heightM, crownM }) => ({ ...placeOf(column, row), heightM, crownM }));
  }
}

export function quadkey(x: number, y: number, zoom: number): string {
  return Array.from({ length: zoom }, (_, i) => {
    const bit = zoom - 1 - i;
    return ((x >> bit) & 1) + 2 * ((y >> bit) & 1);
  }).join("");
}

function openerFor({ requestTimeoutMs }: ServiceConfig["canopy"], userAgent: string): OpenCanopy {
  const headers = { "User-Agent": userAgent };
  return async (url, leastWidth) => {
    const signal = AbortSignal.timeout(requestTimeoutMs);
    const { status } = await fetch(url, { method: "HEAD", headers, signal });
    if (status === NOT_FOUND) return undefined;
    const image = await smallestImage(await fromUrl(url, { headers }, signal), leastWidth);
    return {
      size: image.getWidth(),
      read: async ({ left, top, right, bottom }) =>
        (await image.readRasters({ window: [left, top, right, bottom], interleave: true, signal })) as unknown as Uint8Array,
    };
  };
}

async function smallestImage(file: Awaited<ReturnType<typeof fromUrl>>, leastWidth: number) {
  let best = await file.getImage();
  const count = await file.getImageCount();
  for (let i = 1; i < count; i++) {
    const image = await file.getImage(i);
    if (image.getWidth() >= leastWidth && image.getWidth() < best.getWidth()) best = image;
  }
  return best;
}
