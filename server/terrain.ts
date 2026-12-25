import { Projection, toTilePosition, type Area, type Point } from "../src/geo/projection";
import type { ServiceConfig } from "./config";
import type { DiskCache } from "./disk-cache";
import { HttpError } from "./http-error";
import { decodePng, type RgbImage } from "./png";

export type HeightGridHeader = { cells: number; cellSize: number; half: number };

type Pixel = { x: number; y: number };
type TileSet = Map<string, RgbImage>;

const TILE_PIXELS = 256;

export class TerrainClient {
  #settings: ServiceConfig["terrain"];
  #userAgent: string;
  #cache: DiskCache;
  #request: typeof fetch;

  constructor(settings: ServiceConfig["terrain"], userAgent: string, cache: DiskCache, request: typeof fetch = fetch) {
    this.#settings = settings;
    this.#userAgent = userAgent;
    this.#cache = cache;
    this.#request = request;
  }

  async loadGrid(area: Area): Promise<{ header: HeightGridHeader; heights: Float32Array }> {
    const header = gridOver(area, this.#settings);
    const projection = new Projection(area);
    const toPixel = (point: Point): Pixel => {
      const tile = toTilePosition(projection.toLatLon(point), this.#settings.zoom);
      return { x: tile.x * TILE_PIXELS - 0.5, y: tile.y * TILE_PIXELS - 0.5 };
    };
    const { half, cells, cellSize } = header;
    const tiles = await this.#loadTilesBetween(toPixel({ x: -half, z: -half }), toPixel({ x: half, z: half }));
    const heights = new Float32Array(cells * cells);
    for (let index = 0; index < heights.length; index++) {
      const column = index % cells;
      const row = (index - column) / cells;
      heights[index] = sampleBilinear(tiles, toPixel({ x: column * cellSize - half, z: row * cellSize - half }));
    }
    return { header, heights };
  }

  async #loadTilesBetween(first: Pixel, last: Pixel): Promise<TileSet> {
    const requests: Promise<[string, RgbImage]>[] = [];
    for (let y = tileOf(first.y); y <= tileOf(last.y + 1); y++) {
      for (let x = tileOf(first.x); x <= tileOf(last.x + 1); x++) {
        requests.push(this.#loadTile(x, y).then((image) => [tileKey(x, y), image]));
      }
    }
    return new Map(await Promise.all(requests));
  }

  async #loadTile(x: number, y: number): Promise<RgbImage> {
    const { zoom, tileUrl } = this.#settings;
    const url = tileUrl.replace("{z}", String(zoom)).replace("{x}", String(x)).replace("{y}", String(y));
    const data = await this.#cache.getOrFetch("terrain", url, () => this.#download(url));
    return decodePng(data);
  }

  async #download(url: string): Promise<Uint8Array> {
    const response = await this.#request(url, { headers: { "User-Agent": this.#userAgent } });
    if (!response.ok) throw new HttpError(502, `The elevation service replied with HTTP ${response.status}.`);
    return new Uint8Array(await response.arrayBuffer());
  }
}

export function gridOver(area: Area, { cellSizeM, marginM }: ServiceConfig["terrain"]): HeightGridHeader {
  const intervals = Math.ceil((area.size + marginM * 2) / cellSizeM);
  return { cells: intervals + 1, cellSize: cellSizeM, half: (intervals * cellSizeM) / 2 };
}

export function elevationAt(image: RgbImage, x: number, y: number): number {
  const index = (y * image.width + x) * image.channels;
  return image.pixels[index] * 256 + image.pixels[index + 1] + image.pixels[index + 2] / 256 - 32768;
}

function sampleBilinear(tiles: TileSet, { x, y }: Pixel): number {
  const left = Math.floor(x);
  const top = Math.floor(y);
  const upper = mix(pixelAt(tiles, left, top), pixelAt(tiles, left + 1, top), x - left);
  const lower = mix(pixelAt(tiles, left, top + 1), pixelAt(tiles, left + 1, top + 1), x - left);
  return mix(upper, lower, y - top);
}

function pixelAt(tiles: TileSet, x: number, y: number): number {
  const tileX = tileOf(x);
  const tileY = tileOf(y);
  const image = tiles.get(tileKey(tileX, tileY));
  if (!image) throw new Error(`elevation tile ${tileX}/${tileY} was not loaded`);
  return elevationAt(image, x - tileX * TILE_PIXELS, y - tileY * TILE_PIXELS);
}

function tileOf(pixel: number): number {
  return Math.floor(pixel / TILE_PIXELS);
}

function tileKey(x: number, y: number): string {
  return `${x}/${y}`;
}

function mix(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}
