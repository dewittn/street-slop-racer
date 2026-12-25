import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import settings from "../../config/places.json";
import type { Area, LatLon } from "../../src/geo/projection";
import type { ServiceConfig } from "../config";
import type { DiskCache } from "../disk-cache";
import { toLatLon, type TilePlace } from "../tile-scenery";
import { tilesOver } from "../tiles-over";
import { overtureTiles, type LoadTile } from "./overture";

export type PlaceGroup = "storefront" | "office" | "hotel" | "worship" | "school" | "civic";
export type KnownPlace = LatLon & { group: PlaceGroup };

const FORMAT_VERSION = 1;
const NOT_IN_A_BUILDING = "nothing";
const groupsByTheme = settings.groupsByTheme as Partial<Record<string, string>>;
const groupsByCategory = settings.groupsByCategory as Partial<Record<string, string>>;

export class Places {
  readonly #zoom: number;
  readonly #cache: DiskCache;
  readonly #load: LoadTile;

  constructor(overture: ServiceConfig["overture"], userAgent: string, cache: DiskCache, load: LoadTile = overtureTiles(overture, userAgent, "places")) {
    this.#zoom = overture.zoom;
    this.#cache = cache;
    this.#load = load;
  }

  async load(area: Area): Promise<KnownPlace[]> {
    return (await Promise.all(tilesOver(area, this.#zoom).map((place) => this.#placesOn(place)))).flat();
  }

  async #placesOn(place: TilePlace): Promise<KnownPlace[]> {
    const key = `v${FORMAT_VERSION}:${place.zoom}/${place.x}/${place.y}`;
    const data = await this.#cache.getOrFetch("places", key, async () => new TextEncoder().encode(JSON.stringify(readPlaces(await this.#load(place), place))));
    return JSON.parse(new TextDecoder().decode(data)) as KnownPlace[];
  }
}

export function readPlaces(data: Uint8Array, { x, y, zoom }: TilePlace): KnownPlace[] {
  const layer = new VectorTile(new PbfReader(data)).layers.place;
  const found: KnownPlace[] = [];
  for (let i = 0; layer && i < layer.length; i++) {
    const feature = layer.feature(i);
    const group = groupOf(feature.properties);
    const [[at]] = feature.loadGeometry();
    const isHere = at.x >= 0 && at.y >= 0 && at.x < layer.extent && at.y < layer.extent;
    if (group && isHere) found.push({ ...toLatLon(x + at.x / layer.extent, y + at.y / layer.extent, 2 ** zoom), group });
  }
  return found;
}

export function groupOf({ basic_category: category, taxonomy, confidence, operating_status: status }: Record<string, unknown>): PlaceGroup | undefined {
  if (!(Number(confidence) >= settings.leastConfidence) || (status !== undefined && status !== "open")) return undefined;
  const theme = /"hierarchy":\["([^"]+)"/.exec(String(taxonomy ?? ""))?.[1] ?? "";
  const group = groupsByCategory[String(category)] ?? groupsByTheme[theme];
  return group === NOT_IN_A_BUILDING ? undefined : (group as PlaceGroup | undefined);
}
