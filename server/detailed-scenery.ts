import type { Area } from "../src/geo/projection";
import type { OsmData, OsmElement } from "../src/world/osm";
import type { OverpassClient } from "./overpass";
import type { SceneryTiles } from "./scenery-tiles";

export async function loadDetailedScenery(
  area: Area,
  overpass: Pick<OverpassClient, "load">,
  tiles: Pick<SceneryTiles, "loadZones">,
): Promise<OsmData> {
  const [scenery, zones] = await Promise.all([overpass.load("scenery", area), tiles.loadZones(area).catch(goWithoutZones)]);
  const { elements } = JSON.parse(new TextDecoder().decode(scenery)) as OsmData;
  return { elements: [...elements, ...zones] };
}

function goWithoutZones(error: unknown): OsmElement[] {
  process.stderr.write(`Zones didn't load, so building types come from their neighbours: ${String(error)}\n`);
  return [];
}
