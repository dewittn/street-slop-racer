import roads from "../config/roads.json";
import { areaKey, isDetailed, overpassBounds } from "./area";
import type { Area } from "../src/geo/projection";
import type { DiskCache } from "./disk-cache";
import type { ServiceConfig } from "./config";
import { HttpError } from "./http-error";

export type OverpassLayer = "streets" | "scenery";

const QUERY_VERSION = 1;

const LAYER_STATEMENTS: Record<OverpassLayer, string[]> = {
  streets: ['way["highway"]', 'node["highway"="traffic_signals"]'],
  scenery: [
    'way["building"]',
    'relation["building"]["type"="multipolygon"]',
    'way["leisure"~"^(park|garden|pitch|playground|golf_course)$"]',
    'relation["leisure"="park"]["type"="multipolygon"]',
    'way["landuse"~"^(grass|forest|recreation_ground|cemetery|meadow|village_green)$"]',
    'way["natural"~"^(water|wood|beach|coastline|scrub|grassland)$"]',
    'relation["natural"="water"]["type"="multipolygon"]',
    'way["waterway"="riverbank"]',
    'node["natural"="tree"]',
  ],
};

const DRIVABLE_WAYS =
  `way["highway"~"^(${Object.keys(roads.classes).join("|")})$"]` +
  `["service"!~"^(${roads.skippedServiceKinds.join("|")})$"]`;

export function buildQuery(layer: OverpassLayer, area: Area, timeoutSeconds: number): string {
  const bounds = overpassBounds(area);
  const wanted = layer === "streets" && !isDetailed(area) ? [DRIVABLE_WAYS, 'node["highway"="traffic_signals"]'] : LAYER_STATEMENTS[layer];
  const statements = wanted.map((statement) => `${statement}(${bounds});`).join("");
  return `[out:json][timeout:${timeoutSeconds}];(${statements});out body geom;`;
}

export class OverpassClient {
  #settings: ServiceConfig["overpass"];
  #userAgent: string;
  #cache: DiskCache;
  #request: typeof fetch;

  constructor(settings: ServiceConfig["overpass"], userAgent: string, cache: DiskCache, request: typeof fetch = fetch) {
    this.#settings = settings;
    this.#userAgent = userAgent;
    this.#cache = cache;
    this.#request = request;
  }

  load(layer: OverpassLayer, area: Area): Promise<Uint8Array> {
    const key = `${layer}:v${QUERY_VERSION}:${areaKey(area)}`;
    return this.#cache.getOrFetch(layer, key, () => this.#fetchFromMirrors(layer, area));
  }

  async #fetchFromMirrors(layer: OverpassLayer, area: Area): Promise<Uint8Array> {
    const query = buildQuery(layer, area, this.#settings.queryTimeoutSeconds);
    const failures: string[] = [];
    for (let attempt = 0; attempt < this.#settings.rounds; attempt++) {
      if (attempt > 0) await Bun.sleep(this.#settings.retryDelayMs * 2 ** (attempt - 1));
      for (const mirror of this.#settings.mirrors) {
        try {
          return await this.#fetchFrom(mirror, query);
        } catch (error) {
          failures.push(`${new URL(mirror).host}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    process.stderr.write(`Overpass failed for ${layer}\n  ${failures.join("\n  ")}\n`);
    throw new HttpError(502, "The OpenStreetMap servers are busy. Wait a minute, then try again.");
  }

  async #fetchFrom(mirror: string, query: string): Promise<Uint8Array> {
    const response = await this.#request(mirror, {
      method: "POST",
      headers: { "User-Agent": this.#userAgent, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ data: query }).toString(),
      signal: AbortSignal.timeout(this.#settings.requestTimeoutMs),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = new Uint8Array(await response.arrayBuffer());
    assertCompleteResult(data);
    return data;
  }
}

export function assertCompleteResult(data: Uint8Array): void {
  const reply = new TextDecoder().decode(data);
  let parsed: { elements?: unknown; remark?: string };
  try {
    parsed = JSON.parse(reply);
  } catch {
    throw new Error(/runtime error: [^<]*/.exec(reply)?.[0].trim() ?? "the reply was not JSON");
  }
  if (!Array.isArray(parsed.elements)) throw new Error("the reply had no elements");
  if (parsed.remark?.includes("error")) throw new Error(parsed.remark);
}
