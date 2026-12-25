import type { Area } from "../../src/geo/projection";
import { areaKey, isDetailed } from "../area";
import type { ServiceConfig } from "../config";
import { within } from "../deadline";
import type { DiskCache } from "../disk-cache";
import { gridOver } from "../terrain";
import { aerialGreen } from "./aerial-green";
import { satelliteGreen } from "./satellite-green";

const FORMAT_VERSION = 1;

export class Greenness {
  readonly #config: ServiceConfig;
  readonly #cache: DiskCache;
  readonly #request: typeof fetch;

  constructor(config: ServiceConfig, cache: DiskCache, request: typeof fetch = fetch) {
    this.#config = config;
    this.#cache = cache;
    this.#request = request;
  }

  async load(area: Area, country: string): Promise<Uint8Array> {
    const { greenness, terrain, userAgent } = this.#config;
    const grid = gridOver(area, terrain);
    const key = `v${FORMAT_VERSION}:${areaKey(area)}`;
    if (isDetailed(area) && greenness.aerial.countries.includes(country)) {
      const photos = this.#cache.getOrFetch("aerial-green", key, () => aerialGreen(area, grid, greenness.aerial, userAgent, this.#request));
      const seen = await Promise.race([photos.catch(reportMissing), Bun.sleep(greenness.aerial.patienceMs)]);
      if (seen) return seen;
    }
    return this.#cache.getOrFetch("satellite-green", key, () =>
      within(satelliteGreen(area, grid, greenness.satellite, userAgent), greenness.satellite.requestTimeoutMs, "The satellite image"),
    );
  }
}

function reportMissing(error: unknown): undefined {
  process.stderr.write(`No aerial photos, so satellite images show what is green: ${String(error)}\n`);
}
