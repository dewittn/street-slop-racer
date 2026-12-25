import { Projection, toTilePosition, type Area } from "../src/geo/projection";
import type { GridShape } from "../src/world/grid-points";
import type { DiskCache } from "./disk-cache";
import { HttpError } from "./http-error";
import { HeightMosaic, type HeightMap, type TileSpan } from "./height-mosaic";
import { decodePng, type RgbImage } from "./png";

export type HeightService = { tileUrl: string; tilePixels: number; zoom: number; lowestZoom: number; leastFineZoom?: number };
export type Outside = { userAgent: string; cache: DiskCache; request: typeof fetch };
type Images = Map<string, Promise<RgbImage | undefined>>;

const NOT_FOUND = 404;
const NOTHING = new Uint8Array(0);

export class HeightTiles {
  readonly #kind: string;
  readonly #service: HeightService;
  readonly #outside: Outside;

  constructor(kind: string, service: HeightService, outside: Outside) {
    this.#kind = kind;
    this.#service = service;
    this.#outside = outside;
  }

  async over(area: Area, grid: GridShape): Promise<HeightMap> {
    const { zoom, tilePixels } = this.#service;
    const projection = new Projection(area);
    const pixelsAlong = (axis: "x" | "y") =>
      Float64Array.from({ length: grid.cells }, (_, i) => {
        const metres = i * grid.cellSize - grid.half;
        return toTilePosition(projection.toLatLon({ x: metres, z: metres }), zoom)[axis] * tilePixels - 0.5;
      });
    const [columns, rows] = [pixelsAlong("x"), pixelsAlong("y")];
    const mosaic = new HeightMosaic(tilePixels, spanOf(columns, tilePixels), spanOf(rows, tilePixels));
    const images: Images = new Map();
    await Promise.all(mosaic.tiles.map(([x, y]) => this.#fill(mosaic, x, y, images)));
    return mosaic.sampledAt(columns, rows);
  }

  async #fill(mosaic: HeightMosaic, tileX: number, tileY: number, images: Images): Promise<void> {
    const { zoom, lowestZoom, leastFineZoom = Infinity } = this.#service;
    for (let found = zoom; found >= lowestZoom; found--) {
      const parts = 2 ** (zoom - found);
      const url = this.#urlOf(found, Math.floor(tileX / parts), Math.floor(tileY / parts));
      const loading = images.get(url) ?? this.#load(url);
      images.set(url, loading);
      const image = await loading;
      if (image) return mosaic.put(image, { tileX, tileY, parts, isFine: found >= leastFineZoom });
    }
    throw new HttpError(502, "The elevation service has no heights for this place.");
  }

  async #load(url: string): Promise<RgbImage | undefined> {
    const data = await this.#outside.cache.getOrFetch(this.#kind, url, () => this.#download(url));
    if (data.length === 0) return undefined;
    return decodePng(url.endsWith(".webp") ? await new Bun.Image(data).png({ compressionLevel: 1 }).bytes() : data);
  }

  async #download(url: string): Promise<Uint8Array> {
    const { request, userAgent } = this.#outside;
    const response = await request(url, { headers: { "User-Agent": userAgent } });
    if (response.status === NOT_FOUND) return NOTHING;
    if (!response.ok) throw new HttpError(502, `The elevation service replied with HTTP ${response.status}.`);
    return new Uint8Array(await response.arrayBuffer());
  }

  #urlOf(zoom: number, x: number, y: number): string {
    return this.#service.tileUrl.replace("{z}", String(zoom)).replace("{x}", String(x)).replace("{y}", String(y));
  }
}

function spanOf(pixels: Float64Array, tilePixels: number): TileSpan {
  const tileOf = (pixel: number) => Math.floor(pixel / tilePixels);
  return { first: tileOf(pixels[0]), last: tileOf(pixels[pixels.length - 1] + 1) };
}
