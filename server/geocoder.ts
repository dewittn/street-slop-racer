import type { LatLon } from "../src/geo/projection";
import type { ServiceConfig } from "./config";
import type { DiskCache } from "./disk-cache";
import { HttpError } from "./http-error";

export type Place = LatLon & { name: string };
export type DrivingSide = "left" | "right";

type NominatimPlace = { lat: string; lon: string; display_name: string };
type NominatimReverse = { address?: { country_code?: string } };

const MAX_QUERY_LENGTH = 200;
const COUNTRY_ZOOM = "3";

export class Geocoder {
  #settings: ServiceConfig["geocoder"];
  #leftDrivingCountries: Set<string>;
  #userAgent: string;
  #cache: DiskCache;
  #request: typeof fetch;

  constructor(config: ServiceConfig, cache: DiskCache, request: typeof fetch = fetch) {
    this.#settings = config.geocoder;
    this.#leftDrivingCountries = new Set(config.leftDrivingCountries);
    this.#userAgent = config.userAgent;
    this.#cache = cache;
    this.#request = request;
  }

  async search(text: string | null): Promise<Place[]> {
    const query = text?.trim() ?? "";
    if (!query || query.length > MAX_QUERY_LENGTH) throw new HttpError(400, "Type a place to search for.");
    const parameters = new URLSearchParams({ q: query, format: "jsonv2", limit: String(this.#settings.maxResults) });
    const results = await this.#load<NominatimPlace[]>(`${this.#settings.searchUrl}?${parameters}`);
    return results.map(({ lat, lon, display_name }) => ({ lat: Number(lat), lon: Number(lon), name: display_name }));
  }

  async drivingSide(place: LatLon): Promise<DrivingSide> {
    return this.#leftDrivingCountries.has(await this.countryOf(place)) ? "left" : "right";
  }

  async countryOf({ lat, lon }: LatLon): Promise<string> {
    const parameters = new URLSearchParams({
      lat: lat.toFixed(2),
      lon: lon.toFixed(2),
      format: "jsonv2",
      zoom: COUNTRY_ZOOM,
    });
    const place = await this.#load<NominatimReverse>(`${this.#settings.reverseUrl}?${parameters}`);
    return place.address?.country_code ?? "";
  }

  async #load<T>(url: string): Promise<T> {
    const data = await this.#cache.getOrFetch("place", url, async () => {
      const response = await this.#request(url, { headers: { "User-Agent": this.#userAgent }, signal: AbortSignal.timeout(this.#settings.requestTimeoutMs) });
      if (!response.ok) throw new HttpError(502, `The place search replied with HTTP ${response.status}.`);
      return new Uint8Array(await response.arrayBuffer());
    });
    return JSON.parse(new TextDecoder().decode(data)) as T;
  }
}
