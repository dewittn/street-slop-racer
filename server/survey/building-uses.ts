import type { Area, LatLon } from "../../src/geo/projection";
import type { ServiceConfig } from "../config";
import type { DiskCache } from "../disk-cache";
import { HttpError } from "../http-error";
import { toLatLon, type TilePlace } from "../tile-scenery";
import { tilesOver } from "../tiles-over";

export type BuildingUse = LatLon & { use: string };
type Reply = {
  features?: { attributes: { PRIM_OCC?: string }; centroid?: { x: number; y: number } }[];
  exceededTransferLimit?: boolean;
  error?: { message: string };
};

const UNKNOWN = "Unclassified";

export class BuildingUses {
  readonly #settings: ServiceConfig["buildingUses"];
  readonly #userAgent: string;
  readonly #cache: DiskCache;
  readonly #request: typeof fetch;

  constructor(settings: ServiceConfig["buildingUses"], userAgent: string, cache: DiskCache, request: typeof fetch = fetch) {
    this.#settings = settings;
    this.#userAgent = userAgent;
    this.#cache = cache;
    this.#request = request;
  }

  covers(country: string): boolean {
    return this.#settings.countries.includes(country);
  }

  async load(area: Area): Promise<BuildingUse[]> {
    const waiting = tilesOver(area, this.#settings.zoom);
    const found: BuildingUse[] = [];
    const work = async () => {
      for (let place = waiting.pop(); place; place = waiting.pop()) found.push(...(await this.#usesOn(place)));
    };
    await Promise.all(Array.from({ length: this.#settings.atOnce }, work));
    return found;
  }

  async #usesOn(place: TilePlace): Promise<BuildingUse[]> {
    const data = await this.#cache.getOrFetch("building-uses", `${place.zoom}/${place.x}/${place.y}`, async () =>
      new TextEncoder().encode(JSON.stringify(await this.#fetchAll(place))),
    );
    return JSON.parse(new TextDecoder().decode(data)) as BuildingUse[];
  }

  async #fetchAll(place: TilePlace): Promise<BuildingUse[]> {
    const { mostPages, pageSize } = this.#settings;
    const uses: BuildingUse[] = [];
    for (let page = 0; page < mostPages; page++) {
      const { features = [], exceededTransferLimit } = await this.#fetchPage(place, page * pageSize);
      for (const { attributes, centroid } of features) {
        const use = attributes.PRIM_OCC;
        if (use && use !== UNKNOWN && centroid) uses.push({ lat: centroid.y, lon: centroid.x, use });
      }
      if (!exceededTransferLimit) break;
    }
    return uses;
  }

  async #fetchPage({ x, y, zoom }: TilePlace, offset: number): Promise<Reply> {
    const [northWest, southEast] = [toLatLon(x, y, 2 ** zoom), toLatLon(x + 1, y + 1, 2 ** zoom)];
    const query = new URLSearchParams({
      where: "1=1",
      geometry: [northWest.lon, southEast.lat, southEast.lon, northWest.lat].join(","),
      geometryType: "esriGeometryEnvelope",
      inSR: "4326",
      outSR: "4326",
      outFields: "PRIM_OCC",
      returnGeometry: "false",
      returnCentroid: "true",
      orderByFields: "OBJECTID",
      resultOffset: String(offset),
      resultRecordCount: String(this.#settings.pageSize),
      f: "json",
    });
    const response = await this.#request(`${this.#settings.queryUrl}?${query}`, {
      headers: { "User-Agent": this.#userAgent },
      signal: AbortSignal.timeout(this.#settings.requestTimeoutMs),
    });
    if (!response.ok) throw new HttpError(502, `The building uses service replied with HTTP ${response.status}.`);
    const reply = (await response.json()) as Reply;
    if (reply.error) throw new HttpError(502, `The building uses service said: ${reply.error.message}`);
    return reply;
  }
}
