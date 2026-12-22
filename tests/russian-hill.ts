import area from "../fixtures/russian-hill/area.json";
import { buildCity } from "../src/world/build-city";
import type { City } from "../src/world/city";
import type { OsmData } from "../src/world/osm";
import { buildRoadNetwork, type RoadNetwork } from "../src/world/road-network";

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

export async function loadRussianHill(): Promise<City> {
  const elevations = await unzip("terrain.bin.gz");
  return buildCity({
    area,
    network: await loadRussianHillNetwork(),
    scenery: await loadOsm("scenery.json.gz"),
    terrain: { shape: area.grid, elevations: new Float32Array(elevations.slice().buffer) },
    drivingSide: "right",
  });
}
