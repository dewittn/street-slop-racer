import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { FetchSource, PMTiles } from "pmtiles";
import type { Area } from "../../src/geo/projection";
import type { ServiceConfig } from "../config";
import type { DiskCache } from "../disk-cache";
import { HttpError } from "../http-error";
import { readShapes, type TilePlace } from "../tile-scenery";
import { tilesOver } from "../tiles-over";
import { joinParts, type SurveyedBuilding } from "./building-parts";
import { mapIdOf, tagsOf, type BuildingFacts } from "./building-tags";

export type LoadTile = (place: TilePlace) => Promise<Uint8Array>;

export class BuildingTiles {
  readonly #settings: ServiceConfig["buildingTiles"];
  readonly #cache: DiskCache;
  readonly #load: LoadTile;

  constructor(settings: ServiceConfig["buildingTiles"], userAgent: string, cache: DiskCache, load: LoadTile = loaderFor(settings, userAgent)) {
    this.#settings = settings;
    this.#cache = cache;
    this.#load = load;
  }

  async load(area: Area): Promise<SurveyedBuilding[]> {
    const tiles = await Promise.all(tilesOver(area, this.#settings.zoom).map(async (place) => readBuildings(await this.#tile(place), place)));
    return joinParts(tiles.flatMap(({ outlines }) => outlines), tiles.flatMap(({ parts }) => parts));
  }

  #tile(place: TilePlace): Promise<Uint8Array> {
    return this.#cache.getOrFetch("building-tile", `${place.zoom}/${place.x}/${place.y}`, () => this.#load(place));
  }
}

export function readBuildings(data: Uint8Array, place: TilePlace): { outlines: SurveyedBuilding[]; parts: SurveyedBuilding[] } {
  const { building, building_part: part } = new VectorTile(new PbfReader(data)).layers;
  return { outlines: readShapes(building, place, "building", describe), parts: readShapes(part, place, "building", describe) };
}

function describe({ element, properties }: Parameters<Parameters<typeof readShapes>[3]>[0]): SurveyedBuilding | undefined {
  const facts = properties as BuildingFacts;
  if (isTrue(facts.is_underground)) return undefined;
  const mapId = mapIdOf(facts);
  return {
    element: { ...element, id: mapId ?? element.id, tags: tagsOf(facts) },
    mapId,
    key: String(facts.id),
    partOf: facts.building_id === undefined ? undefined : String(facts.building_id),
    hasParts: isTrue(facts.has_parts),
  };
}

function isTrue(value: unknown): boolean {
  return value === true || value === "true";
}

function loaderFor(settings: ServiceConfig["buildingTiles"], userAgent: string): LoadTile {
  const headers = new Headers({ "User-Agent": userAgent });
  const timeLimit = () => AbortSignal.timeout(settings.requestTimeoutMs);
  let archive: Promise<PMTiles> | undefined;
  const open = async (): Promise<PMTiles> => {
    const response = await fetch(settings.catalogUrl, { headers, signal: timeLimit() });
    if (!response.ok) throw new HttpError(502, `The building survey replied with HTTP ${response.status}.`);
    const { latest } = (await response.json()) as { latest: string };
    return new PMTiles(new FetchSource(settings.archiveUrl.replace("{release}", latest), headers));
  };
  return async ({ x, y, zoom }) => {
    archive ??= open();
    archive.catch(() => (archive = undefined));
    const tile = await (await archive).getZxy(zoom, x, y, timeLimit());
    return new Uint8Array(tile?.data ?? new ArrayBuffer(0));
  };
}
