import bridges from "../../config/bridges.json";
import { Projection, type Area } from "../geo/projection";
import type { TerrainData } from "./api";
import { rampUpToBridges, roadsNearBridges } from "./approaches";
import { planBarriers } from "./barriers";
import { BlockMap } from "./blocks";
import { buildDecks } from "./bridges";
import { BuildingIndex } from "./building-index";
import { buildBuildings, type Building } from "./buildings";
import { separateCarriageways } from "./carriageways";
import type { City, CitySurvey, DrivingSide, PlacedBuilding } from "./city";
import { CityProps } from "./city-props";
import { ZoneMap } from "./districts";
import { clearDecks, narrowRoads, openPassages } from "./fit-streets";
import { Ground } from "./ground";
import { markHighways } from "./highways";
import { LandCover } from "./land-cover";
import { buildLandscape } from "./landscape";
import type { OsmData } from "./osm";
import { ParkedCars } from "./parked-cars";
import { readPaths } from "./paths";
import { Planting } from "./planting";
import { placeFixtures } from "./props";
import { RoadGrades } from "./road-grades";
import { RoadIndex } from "./road-index";
import type { RoadNetwork } from "./road-network";
import { planSignals } from "./signals";
import { SurfaceContacts } from "./surface-contacts";
import { Terrain } from "./terrain";
import { buildWalls } from "./walls";

const FOUNDATION_M = 1.5;

export type CitySources = {
  area: Area;
  network: RoadNetwork;
  scenery: OsmData;
  terrain: TerrainData;
  drivingSide: DrivingSide;
  survey?: CitySurvey;
  streets?: OsmData;
};

export function buildCity({ area, network: mapped, scenery, terrain: elevation, drivingSide, survey = {}, streets }: CitySources): City {
  const standing = openPassages(buildBuildings(scenery, area), mapped);
  const wide = markHighways(narrowRoads(mapped, standing));
  const contacts = new SurfaceContacts(wide, new RoadIndex(wide), roadsNearBridges(wide), bridges.sampleM);
  const level = separateCarriageways(wide, contacts);
  const landscape = buildLandscape(scenery, area);
  const terrain = new Terrain(elevation.shape, elevation.elevations);
  const grades = new RoadGrades(level, contacts, ({ x, z }) => terrain.at(x, z));
  terrain.flattenRoads(level, landscape.hasCoastline, grades);
  const waterLevels = terrain.sinkWater(landscape.surfaces);
  const network = rampUpToBridges(level, contacts, terrain);
  const roads = new RoadIndex(network);
  const decks = buildDecks({ network, roads, contacts, terrain, grades, lowest: terrain.lowestRoad(landscape.hasCoastline) });
  const ground = new Ground(terrain, decks);
  const barriers = planBarriers({ network, roads, contacts, terrain, decks });
  const placed = standing.map((building) => placeBuilding(building, terrain));
  const buildings = clearDecks(placed, decks.filter(({ edge }) => edge.isBridge));
  const signals = planSignals(network);
  const blocks = new BlockMap(terrain.shape.half, buildings, new ZoneMap(scenery, new Projection(area)));
  const cover = new LandCover({ ground, landscape, buildings, blocks, survey });
  const paths = readPaths([...(streets?.elements ?? []), ...scenery.elements], area, roads);
  const fixtures = placeFixtures({ network, roads, ground, signals, drivingSide });
  const props = new CityProps(fixtures, new Planting({ network, roads, buildings, ground, landscape, cover, paths, survey: survey.trees }));
  const { half } = network;
  return {
    area,
    half,
    network,
    roads,
    paths,
    ground,
    buildings,
    hasSurroundings: scenery.hasSurroundings ?? false,
    surveyed: [...(scenery.surveyed ?? []), ...(survey.trees ? ["trees" as const] : [])],
    landscape,
    waterLevels,
    barriers,
    walls: buildWalls(buildings, barriers, half),
    cover,
    props,
    parked: new ParkedCars({ network, roads, paths, ground, cover, half, props, drivingSide, buildings: new BuildingIndex(buildings) }),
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
