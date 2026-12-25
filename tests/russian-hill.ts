import area from "../fixtures/russian-hill/area.json";
import { buildCity } from "../src/world/build-city";
import type { City } from "../src/world/city";
import { unpackHeights } from "../src/world/height-code";
import type { OsmData } from "../src/world/osm";
import { NO_PARKED_CARS } from "../src/world/parked-cars";
import { buildRoadNetwork, type RoadNetwork } from "../src/world/road-network";

export const areaOfHill = area;

const FOLDER = new URL("../fixtures/russian-hill/", import.meta.url);

async function unzip(name: string): Promise<Uint8Array> {
  return Bun.gunzipSync(new Uint8Array(await Bun.file(new URL(name, FOLDER)).arrayBuffer()));
}

async function loadOsm(name: string): Promise<OsmData> {
  return JSON.parse(new TextDecoder().decode(await unzip(name))) as OsmData;
}

export async function loadRussianHillNetwork(): Promise<RoadNetwork> {
  return buildRoadNetwork(await loadOsm("streets.json.gz"), area);
}

export async function hillSources() {
  const [streets, scenery, elevations] = await Promise.all([loadOsm("streets.json.gz"), loadOsm("scenery.json.gz"), unzip("terrain.bin.gz")]);
  return {
    area,
    streets,
    network: buildRoadNetwork(streets, area),
    scenery,
    terrain: { ...area.grid, elevations: unpackHeights(elevations, area.grid.shape.cells) },
    drivingSide: "right" as const,
  };
}

export type HillSources = Awaited<ReturnType<typeof hillSources>>;

export async function loadRussianHill(): Promise<City> {
  return buildCity(await hillSources());
}

export function emptyKerbs(city: City): City {
  return { ...city, parked: NO_PARKED_CARS };
}

export async function loadHillWithEmptyKerbs(): Promise<City> {
  return emptyKerbs(await loadRussianHill());
}
