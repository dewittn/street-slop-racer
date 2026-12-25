import type { RoadNetwork } from "../src/world/road-network";
import { buildCity } from "../src/world/build-city";
import type { City, DrivingSide } from "../src/world/city";
import type { OsmData } from "../src/world/osm";
import { buildRoadNetwork } from "../src/world/road-network";
import { haveSameSources, SURVEY_SOURCES, type SurveySource } from "../src/world/survey-sources";
import { TreeSurvey } from "../src/world/tree-survey";
import type { Area } from "../src/geo/projection";
import { areaKey, isDetailed, parseArea } from "./area";
import type { ServiceConfig } from "./config";
import { loadDetailedScenery } from "./detailed-scenery";
import { DiskCache } from "./disk-cache";
import { Geocoder } from "./geocoder";
import { OverpassClient } from "./overpass";
import { Parcels } from "./parcels";
import { SceneryTiles } from "./scenery-tiles";
import { Surveyor } from "./survey/surveyor";
import { TerrainClient } from "./terrain";

export type Terrain = Awaited<ReturnType<TerrainClient["loadGrid"]>>;

export class WorldSource {
  readonly geocoder: Geocoder;
  readonly tiles: SceneryTiles;
  readonly parcels: Parcels;
  readonly #overpass: OverpassClient;
  readonly #terrain: TerrainClient;
  readonly #surveyor: Surveyor;
  #built?: { key: string; city: City };

  constructor(config: ServiceConfig) {
    const cache = new DiskCache(config.cacheDirectory);
    this.parcels = new Parcels(config.parcels);
    this.#overpass = new OverpassClient(config.overpass, config.userAgent, cache);
    this.tiles = new SceneryTiles(config.sceneryTiles, config.userAgent, cache);
    this.#terrain = new TerrainClient(config.terrain, config.userAgent, cache);
    this.geocoder = new Geocoder(config, cache);
    this.#surveyor = new Surveyor(config, cache, this.geocoder);
  }

  streets(area: Area): Promise<Uint8Array> {
    return this.#overpass.load("streets", area);
  }

  scenery(area: Area, wanted?: readonly SurveySource[]): Promise<OsmData> {
    const hasOwnShapes = isDetailed(area);
    const mapped = hasOwnShapes ? loadDetailedScenery(area, this.#overpass, this.tiles) : this.tiles.load(area);
    return this.#surveyor.improve(area, mapped, hasOwnShapes, wanted);
  }

  trees(area: Area, isNeeded = false): Promise<Uint8Array> {
    return this.#surveyor.treesIn(area, isNeeded);
  }

  greenness(area: Area): Promise<Uint8Array> {
    return this.#surveyor.greennessOf(area);
  }

  terrain(area: Area): Promise<Terrain> {
    return this.#terrain.loadGrid(area);
  }

  async network(area: Area): Promise<RoadNetwork> {
    return buildRoadNetwork(await this.#mappedStreets(checkedArea(area)), area);
  }

  async #mappedStreets(area: Area): Promise<OsmData> {
    return JSON.parse(new TextDecoder().decode(await this.streets(area))) as OsmData;
  }

  async surveysOf(area: Area): Promise<SurveySource[]> {
    const built = this.#built?.key === areaKey(area) ? this.#built.city.surveyed : [];
    if (haveSameSources(built, SURVEY_SOURCES)) return built;
    const wanted = checkedArea(area);
    const [{ surveyed = [] }, trees] = await Promise.all([this.scenery(wanted), this.trees(wanted).catch(() => undefined)]);
    return trees ? [...surveyed, "trees"] : surveyed;
  }

  async city(area: Area, network: RoadNetwork, surveyed: readonly SurveySource[]): Promise<City> {
    const key = areaKey(area);
    if (this.#built?.key === key && haveSameSources(this.#built.city.surveyed, surveyed)) return this.#built.city;
    const wanted = checkedArea(area);
    const [streets, scenery, { header, heights }, drivingSide, trees] = await Promise.all([
      this.#mappedStreets(wanted),
      this.scenery(wanted, surveyed),
      this.terrain(wanted),
      this.geocoder.drivingSide(wanted).catch((): DrivingSide => "right"),
      surveyed.includes("trees") ? this.trees(wanted, true) : undefined,
    ]);
    const survey = { trees: trees && new TreeSurvey(new Uint8Array(trees).buffer) };
    const city = buildCity({ area, network, scenery, terrain: { shape: header, elevations: heights }, drivingSide, survey, streets });
    this.#built = { key, city };
    return city;
  }
}

export function checkedArea({ lat, lon, size }: Area): Area {
  return parseArea(new URLSearchParams({ lat: String(lat), lon: String(lon), size: String(size) }));
}
