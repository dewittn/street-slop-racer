import { boundsOf, toTilePosition, type Area } from "../src/geo/projection";
import type { OsmData, OsmElement } from "../src/world/osm";
import { pickAreaName, readPlaceLabels } from "./area-name";
import type { ServiceConfig } from "./config";
import type { DiskCache } from "./disk-cache";
import { HttpError } from "./http-error";
import { readTile, readZones, type TilePlace } from "./tile-scenery";

export class SceneryTiles {
  #settings: ServiceConfig["sceneryTiles"];
  #userAgent: string;
  #cache: DiskCache;
  #request: typeof fetch;
  #template?: Promise<string>;

  constructor(settings: ServiceConfig["sceneryTiles"], userAgent: string, cache: DiskCache, request: typeof fetch = fetch) {
    this.#settings = settings;
    this.#userAgent = userAgent;
    this.#cache = cache;
    this.#request = request;
  }

  async load(area: Area): Promise<OsmData> {
    return { elements: await this.#read(area, readTile) };
  }

  loadZones(area: Area): Promise<OsmElement[]> {
    return this.#read(area, readZones);
  }

  async nameOf(area: Area): Promise<string | undefined> {
    return pickAreaName(await this.#read(area, readPlaceLabels), area);
  }

  async #read<T>(area: Area, reader: (tile: Uint8Array, place: TilePlace) => T[]): Promise<T[]> {
    const tiles = await Promise.all(this.#tilesOver(area).map(async (place) => reader(await this.#loadTile(place), place)));
    return tiles.flat();
  }

  #tilesOver(area: Area): TilePlace[] {
    const { zoom } = this.#settings;
    const { north, south, east, west } = boundsOf(area);
    const first = toTilePosition({ lat: north, lon: west }, zoom);
    const last = toTilePosition({ lat: south, lon: east }, zoom);
    const places: TilePlace[] = [];
    for (let y = Math.floor(first.y); y <= Math.floor(last.y); y++) {
      for (let x = Math.floor(first.x); x <= Math.floor(last.x); x++) places.push({ x, y, zoom });
    }
    return places;
  }

  #loadTile({ x, y, zoom }: TilePlace): Promise<Uint8Array> {
    return this.#cache.getOrFetch("scenery-tile", `${zoom}/${x}/${y}`, async () => {
      const template = await this.#findTemplate();
      const url = template.replace("{z}", String(zoom)).replace("{x}", String(x)).replace("{y}", String(y));
      return new Uint8Array(await (await this.#fetch(url)).arrayBuffer());
    });
  }

  #findTemplate(): Promise<string> {
    this.#template ??= this.#fetch(this.#settings.indexUrl)
      .then((response) => response.json() as Promise<{ tiles: string[] }>)
      .then(({ tiles }) => tiles[0]);
    this.#template.catch(() => (this.#template = undefined));
    return this.#template;
  }

  async #fetch(url: string): Promise<Response> {
    const response = await this.#request(url, {
      headers: { "User-Agent": this.#userAgent },
      signal: AbortSignal.timeout(this.#settings.requestTimeoutMs),
    });
    if (!response.ok) throw new HttpError(502, `The building map service replied with HTTP ${response.status}.`);
    return response;
  }
}
