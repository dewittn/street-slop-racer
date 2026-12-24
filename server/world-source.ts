import type { RoadNetwork } from "../src/world/road-network";
import { buildCity } from "../src/world/build-city";
import type { City, DrivingSide } from "../src/world/city";
import type { OsmData } from "../src/world/osm";
import { buildRoadNetwork } from "../src/world/road-network";
import type { Area } from "../src/geo/projection";
import { areaKey, isDetailed, parseArea } from "./area";
import type { ServiceConfig } from "./config";
import { loadDetailedScenery } from "./detailed-scenery";
import { DiskCache } from "./disk-cache";
import { Geocoder } from "./geocoder";
import { OverpassClient } from "./overpass";
import { SceneryTiles } from "./scenery-tiles";
import { TerrainClient } from "./terrain";

export type Terrain = Awaited<ReturnType<TerrainClient["loadGrid"]>>;

export class WorldSource {
  readonly geocoder: Geocoder;
  readonly tiles: SceneryTiles;
  readonly #overpass: OverpassClient;
  readonly #terrain: TerrainClient;
  #built?: { key: string; city: City };

  constructor(config: ServiceConfig) {
    const cache = new DiskCache(config.cacheDirectory);
    this.#overpass = new OverpassClient(config.overpass, config.userAgent, cache);
    this.tiles = new SceneryTiles(config.sceneryTiles, config.userAgent, cache);
    this.#terrain = new TerrainClient(config.terrain, config.userAgent, cache);
    this.geocoder = new Geocoder(config, cache);
  }

  streets(area: Area): Promise<Uint8Array> {
    return this.#overpass.load("streets", area);
  }

  scenery(area: Area): Promise<OsmData> {
    return isDetailed(area) ? loadDetailedScenery(area, this.#overpass, this.tiles) : this.tiles.load(area);
  }

  terrain(area: Area): Promise<Terrain> {
    return this.#terrain.loadGrid(area);
  }

  async network(area: Area): Promise<RoadNetwork> {
    const streets = await this.streets(checkedArea(area));
    return buildRoadNetwork(JSON.parse(new TextDecoder().decode(streets)) as OsmData, area);
  }

  async city(area: Area, network: RoadNetwork): Promise<City> {
    const key = areaKey(area);
    if (this.#built?.key === key) return this.#built.city;
    const wanted = checkedArea(area);
    const [scenery, { header, heights }, drivingSide] = await Promise.all([
      this.scenery(wanted),
      this.terrain(wanted),
      this.geocoder.drivingSide(wanted).catch((): DrivingSide => "right"),
    ]);
    const city = buildCity({ area, network, scenery, terrain: { shape: header, elevations: heights }, drivingSide });
    this.#built = { key, city };
    return city;
  }
}

export function checkedArea({ lat, lon, size }: Area): Area {
  return parseArea(new URLSearchParams({ lat: String(lat), lon: String(lon), size: String(size) }));
}
