import { widened, type Area } from "../../src/geo/projection";
import type { OsmData, OsmElement } from "../../src/world/osm";
import { isDetailed } from "../area";
import type { ServiceConfig } from "../config";
import type { DiskCache } from "../disk-cache";
import type { Geocoder } from "../geocoder";
import { BuildingTiles } from "./building-tiles";
import { BuildingUses, type BuildingUse } from "./building-uses";
import { Canopy } from "./canopy";
import { Greenness } from "./greenness";
import { addPlaces } from "./place-facts";
import { Places, type KnownPlace } from "./places";
import { addUses, mergeBuildings } from "./survey-buildings";

export class Surveyor {
  readonly #geocoder: Pick<Geocoder, "countryOf">;
  readonly #buildings: BuildingTiles;
  readonly #uses: BuildingUses;
  readonly #places: Places;
  readonly #canopy: Canopy;
  readonly #greenness: Greenness;
  readonly #marginM: number;

  constructor(config: ServiceConfig, cache: DiskCache, geocoder: Pick<Geocoder, "countryOf">) {
    this.#geocoder = geocoder;
    this.#marginM = config.terrain.marginM;
    this.#buildings = new BuildingTiles(config.overture, config.userAgent, cache);
    this.#places = new Places(config.overture, config.userAgent, cache);
    this.#uses = new BuildingUses(config.buildingUses, config.userAgent, cache);
    this.#canopy = new Canopy(config, cache);
    this.#greenness = new Greenness(config, cache);
  }

  async improve(area: Area, scenery: Promise<OsmData>, keepsMapped: boolean): Promise<OsmData> {
    const surveys = Promise.all([this.#buildings.load(widened(area, this.#marginM)), this.#usesIn(area), this.#placesIn(area)]);
    surveys.catch(() => undefined);
    const { elements } = await scenery;
    try {
      const [buildings, uses, places] = await surveys;
      const mapped = keepsMapped || buildings.length === 0 ? elements : elements.filter(isLand);
      const merged = mergeBuildings(area, this.#marginM, mapped, buildings);
      return { elements: addPlaces(area, addUses(area, merged, uses), places), hasSurroundings: buildings.length > 0 };
    } catch (error) {
      process.stderr.write(`No building survey, so unknown heights and types are guessed: ${String(error)}\n`);
      return { elements };
    }
  }

  treesIn(area: Area): Promise<Uint8Array> {
    return this.#canopy.treesIn(area);
  }

  async greennessOf(area: Area): Promise<Uint8Array> {
    return this.#greenness.load(area, await this.#countryOf(area));
  }

  async #usesIn(area: Area): Promise<BuildingUse[]> {
    if (!this.#uses.covers(await this.#countryOf(area))) return [];
    return this.#uses.load(widened(area, this.#marginM)).catch((error: unknown) => {
      process.stderr.write(`No building uses, so types come from the map and the neighbours: ${String(error)}\n`);
      return [];
    });
  }

  async #placesIn(area: Area): Promise<KnownPlace[]> {
    if (!isDetailed(area)) return [];
    return this.#places.load(widened(area, this.#marginM)).catch((error: unknown) => {
      process.stderr.write(`No places, so shop fronts are guessed: ${String(error)}\n`);
      return [];
    });
  }

  #countryOf(area: Area): Promise<string> {
    return this.#geocoder.countryOf(area).catch(() => "");
  }
}

function isLand({ tags }: OsmElement): boolean {
  return !tags?.building;
}
