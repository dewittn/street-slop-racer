import { Projection, type Area } from "../geo/projection";
import type { TerrainData } from "./api";
import { BlockMap } from "./blocks";
import { buildDecks, rampUpToBridges } from "./bridges";
import { buildBuildings, type Building } from "./buildings";
import type { City, DrivingSide, PlacedBuilding } from "./city";
import { CityProps } from "./city-props";
import { ZoneMap } from "./districts";
import { clearDecks, narrowRoads, openPassages } from "./fit-streets";
import { Ground } from "./ground";
import { LandCover } from "./land-cover";
import { buildLandscape } from "./landscape";
import type { OsmData } from "./osm";
import { Planting } from "./planting";
import { placeFixtures } from "./props";
import { RoadIndex } from "./road-index";
import type { RoadNetwork } from "./road-network";
import { planSignals } from "./signals";
import { Terrain } from "./terrain";
import { buildWalls } from "./walls";

const FOUNDATION_M = 1.5;

export type CitySources = {
  area: Area;
  network: RoadNetwork;
  scenery: OsmData;
  terrain: TerrainData;
  drivingSide: DrivingSide;
};

export function buildCity({ area, network: mapped, scenery, terrain: elevation, drivingSide }: CitySources): City {
  const standing = openPassages(buildBuildings(scenery, area), mapped);
  const network = rampUpToBridges(narrowRoads(mapped, standing));
  const landscape = buildLandscape(scenery, area);
  const terrain = new Terrain(elevation.shape, elevation.elevations);
  terrain.flattenRoads(network, landscape.hasCoastline);
  const waterLevels = terrain.sinkWater(landscape.surfaces);
  const ground = new Ground(terrain, buildDecks(network, terrain));
  const placed = standing.map((building) => placeBuilding(building, terrain));
  const buildings = clearDecks(placed, ground.decks);
  const roads = new RoadIndex(network);
  const signals = planSignals(network);
  const blocks = new BlockMap(network.half, buildings, new ZoneMap(scenery, new Projection(area)));
  const cover = new LandCover({ ground, landscape, buildings, blocks });
  const fixtures = placeFixtures({ network, roads, ground, signals, drivingSide });
  return {
    area,
    half: network.half,
    network,
    roads,
    ground,
    buildings,
    landscape,
    waterLevels,
    walls: buildWalls(buildings, ground, network),
    cover,
    props: new CityProps(fixtures, new Planting({ network, roads, buildings, ground, landscape, cover })),
    signals,
    drivingSide,
  };
}

function placeBuilding(building: Building, terrain: Terrain): PlacedBuilding {
  const corners = building.ring.map(({ x, z }) => terrain.at(x, z));
  const lowest = Math.min(...corners);
  const floorY = corners.reduce((total, height) => total + height, 0) / corners.length;
  const baseY = building.raisedBy > 0 ? floorY + building.raisedBy : lowest - FOUNDATION_M;
  return { ...building, floorY, baseY, topY: Math.max(floorY + building.height, lowest + 2) };
}
