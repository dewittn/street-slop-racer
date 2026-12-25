import type { Area } from "../../src/geo/projection";
import type { OsmData, OsmElement } from "../../src/world/osm";
import type { ServiceConfig } from "../config";
import type { DiskCache } from "../disk-cache";
import type { Geocoder } from "../geocoder";
import { BuildingTiles } from "./building-tiles";
import { BuildingUses, type BuildingUse } from "./building-uses";
import { Canopy } from "./canopy";
import { Greenness } from "./greenness";
import { addUses, mergeBuildings } from "./survey-buildings";

export class Surveyor {
  readonly #geocoder: Pick<Geocoder, "countryOf">;
  readonly #buildings: BuildingTiles;
  readonly #uses: BuildingUses;
  readonly #canopy: Canopy;
  readonly #greenness: Greenness;

  constructor(config: ServiceConfig, cache: DiskCache, geocoder: Pick<Geocoder, "countryOf">) {
    this.#geocoder = geocoder;
    this.#buildings = new BuildingTiles(config.buildingTiles, config.userAgent, cache);
    this.#uses = new BuildingUses(config.buildingUses, config.userAgent, cache);
    this.#canopy = new Canopy(config.canopy, config.userAgent, cache);
    this.#greenness = new Greenness(config, cache);
  }

  async improve(area: Area, scenery: Promise<OsmData>, keepsMapped: boolean): Promise<OsmData> {
    const surveys = Promise.all([this.#buildings.load(area), this.#usesIn(area)]);
    surveys.catch(() => undefined);
    const { elements } = await scenery;
    try {
      const [buildings, uses] = await surveys;
      const mapped = keepsMapped || buildings.length === 0 ? elements : elements.filter(isLand);
      return { elements: addUses(area, mergeBuildings(area, mapped, buildings), uses) };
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
    return this.#uses.load(area).catch((error: unknown) => {
      process.stderr.write(`No building uses, so types come from the map and the neighbours: ${String(error)}\n`);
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
