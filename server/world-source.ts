import type { RoadNetwork } from "../src/world/road-network";
import type { Steps } from "../src/steps";
import { citySteps } from "../src/world/build-city";
import type { City, DrivingSide } from "../src/world/city";
import type { OsmData } from "../src/world/osm";
import { buildRoadNetwork } from "../src/world/road-network";
import { haveSameSources, sceneryPart, sourcesOf, SURVEY_SOURCES, type SurveySource } from "../src/world/survey-sources";
import type { TerrainData } from "../src/world/terrain";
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

export class WorldSource {
  readonly geocoder: Geocoder;
  readonly tiles: SceneryTiles;
  readonly parcels: Parcels;
  readonly #overpass: OverpassClient;
  readonly #terrain: TerrainClient;
  readonly #surveyor: Surveyor;
  #built?: { key: string; surveyed: readonly SurveySource[]; city: Promise<City> };

  constructor(config: ServiceConfig) {
    const cache = new DiskCache(config.cacheDirectory);
    this.parcels = new Parcels(config.parcels);
    this.#overpass = new OverpassClient(config.overpass, config.userAgent, cache);
    this.tiles = new SceneryTiles(config.sceneryTiles, config.userAgent, cache);
    this.#terrain = new TerrainClient(config.terrain, { userAgent: config.userAgent, cache, request: fetch }, (ring) => this.tiles.seaIn(ring));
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

  terrain(area: Area, wanted?: readonly SurveySource[]): Promise<TerrainData> {
    return this.#terrain.loadGrid(area, wanted);
  }

  async network(area: Area): Promise<RoadNetwork> {
    return buildRoadNetwork(await this.#mappedStreets(checkedArea(area)), area);
  }

  async #mappedStreets(area: Area): Promise<OsmData> {
    return JSON.parse(new TextDecoder().decode(await this.streets(area))) as OsmData;
  }

  async surveysOf(area: Area): Promise<SurveySource[]> {
    if (this.#isWholeCityOf(area)) return [...SURVEY_SOURCES];
    const wanted = checkedArea(area);
    const [scenery, trees, terrain] = await Promise.all([this.scenery(wanted), this.trees(wanted).catch(() => undefined), this.terrain(wanted)]);
    return sourcesOf({ scenery, survey: { trees: readTrees(trees) }, terrain });
  }

  async prepare(area: Area): Promise<void> {
    if (this.#isWholeCityOf(area)) return;
    const [network, surveyed] = await Promise.all([this.network(area), this.surveysOf(area)]);
    await this.city(area, network, surveyed);
  }

  city(area: Area, network: RoadNetwork, surveyed: readonly SurveySource[]): Promise<City> {
    const key = areaKey(area);
    if (this.#built?.key === key && haveSameSources(this.#built.surveyed, surveyed)) return this.#built.city;
    const built = { key, surveyed, city: this.#buildCity(area, network, surveyed) };
    this.#built = built;
    built.city.catch(() => {
      if (this.#built === built) this.#built = undefined;
    });
    return built.city;
  }

  #isWholeCityOf(area: Area): boolean {
    return this.#built?.key === areaKey(area) && haveSameSources(this.#built.surveyed, SURVEY_SOURCES);
  }

  async #buildCity(area: Area, network: RoadNetwork, surveyed: readonly SurveySource[]): Promise<City> {
    const wanted = checkedArea(area);
    const [streets, scenery, terrain, drivingSide, trees] = await Promise.all([
      this.#mappedStreets(wanted),
      this.scenery(wanted, sceneryPart(surveyed)),
      this.terrain(wanted, surveyed),
      this.geocoder.drivingSide(wanted).catch((): DrivingSide => "right"),
      surveyed.includes("trees") ? this.trees(wanted, true) : undefined,
    ]);
    return finishBetweenOtherWork(citySteps({ area, network, scenery, terrain, drivingSide, survey: { trees: readTrees(trees) }, streets }));
  }
}

function readTrees(packed?: Uint8Array): TreeSurvey | undefined {
  return packed && new TreeSurvey(new Uint8Array(packed).buffer);
}

async function finishBetweenOtherWork<T>(steps: Steps<T>): Promise<T> {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    await Bun.sleep(0);
  }
}

export function checkedArea({ lat, lon, size }: Area): Area {
  return parseArea(new URLSearchParams({ lat: String(lat), lon: String(lon), size: String(size) }));
}
