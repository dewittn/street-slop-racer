import bridges from "../../config/bridges.json";
import { Projection, type Area } from "../geo/projection";
import { rampUpToBridges, roadsNearBridges } from "./approaches";
import { planBarriers } from "./barriers";
import { BlockMap } from "./blocks";
import { widenBridges } from "./bridge-widths";
import { buildDecks, type Deck } from "./bridges";
import { BuildingIndex } from "./building-index";
import { finish, type Steps } from "../steps";
import { buildingSteps, type Building } from "./buildings";
import { separateCarriageways } from "./carriageways";
import type { City, CitySurvey, DrivingSide, PlacedBuilding } from "./city";
import { CityProps } from "./city-props";
import { ZoneMap } from "./districts";
import { Drives } from "./drives";
import { clearDecks, narrowRoads, openPassages } from "./fit-streets";
import { Ground } from "./ground";
import { markHighways } from "./highways";
import { LandCover } from "./land-cover";
import { buildLandscape } from "./landscape";
import type { OsmData } from "./osm";
import { ParkedCars } from "./parked-cars";
import { pathSteps } from "./paths";
import { Planting } from "./planting";
import { placeFixtures } from "./props";
import { RoadGrades } from "./road-grades";
import { RoadIndex } from "./road-index";
import type { RoadNetwork } from "./road-network";
import { planSignals } from "./signals";
import { SurfaceContacts } from "./surface-contacts";
import { sourcesOf } from "./survey-sources";
import { Terrain, type TerrainData } from "./terrain";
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

export function buildCity(sources: CitySources): City {
  return finish(citySteps(sources));
}

export function* citySteps({ area, network: mapped, scenery, terrain: elevation, drivingSide, survey = {}, streets }: CitySources): Steps<City> {
  const { standing, level, contacts } = yield* fitTogether(yield* buildingSteps(scenery, area), mapped);
  const landscape = buildLandscape(scenery, area);
  const terrain = new Terrain(elevation);
  yield;
  const grades = new RoadGrades(level, contacts, ({ x, z }) => terrain.roadLevelAt(x, z));
  yield* terrain.roadSteps(level, landscape.hasCoastline, grades);
  yield;
  const waterLevels = terrain.sinkWater(landscape.surfaces);
  const network = widenBridges(rampUpToBridges(level, contacts, terrain), contacts, standing);
  yield;
  const roads = new RoadIndex(network);
  const decks = buildDecks({ network, roads, contacts, terrain, grades, lowest: terrain.lowestRoad(landscape.hasCoastline) });
  yield;
  const ground = new Ground(terrain, decks);
  const barriers = planBarriers({ network, roads, contacts, terrain, decks });
  yield;
  const buildings = placeBuildings(standing, terrain, decks);
  yield;
  const signals = planSignals(network);
  const blocks = new BlockMap(terrain.shape.half, buildings, new ZoneMap(scenery, new Projection(area)));
  const cover = new LandCover({ ground, landscape, buildings, blocks, survey });
  yield;
  const paths = yield* pathSteps([...(streets?.elements ?? []), ...scenery.elements], area, roads);
  yield;
  const fixtures = placeFixtures({ network, roads, ground, signals, drivingSide });
  yield;
  const props = new CityProps(fixtures, new Planting({ network, roads, buildings, ground, landscape, cover, paths, survey: survey.trees }));
  return {
    area,
    half: network.half,
    network,
    roads,
    paths,
    drives: new Drives(paths),
    ground,
    buildings,
    hasSurroundings: scenery.hasSurroundings ?? false,
    surveyed: sourcesOf({ scenery, survey, terrain: elevation }),
    landscape,
    waterLevels,
    barriers,
    walls: buildWalls(buildings, barriers, network.half),
    cover,
    props,
    parked: new ParkedCars({ network, roads, paths, ground, cover, half: network.half, props, drivingSide, buildings: new BuildingIndex(buildings) }),
    signals,
    drivingSide,
  };
}

function* fitTogether(buildings: Building[], mapped: RoadNetwork): Steps<{ standing: Building[]; level: RoadNetwork; contacts: SurfaceContacts }> {
  const standing = openPassages(buildings, mapped);
  yield;
  const wide = markHighways(narrowRoads(mapped, standing));
  yield;
  const contacts = new SurfaceContacts(wide, new RoadIndex(wide), roadsNearBridges(wide), bridges.sampleM);
  const level = separateCarriageways(wide, contacts);
  yield;
  return { standing, level, contacts };
}

function placeBuildings(standing: readonly Building[], terrain: Terrain, decks: readonly Deck[]): PlacedBuilding[] {
  const placed = standing.map((building) => placeBuilding(building, terrain));
  return clearDecks(placed, decks.filter(({ edge }) => edge.isBridge));
}

function placeBuilding(building: Building, terrain: Terrain): PlacedBuilding {
  const corners = building.ring.map(({ x, z }) => terrain.at(x, z));
  const lowest = Math.min(...corners);
  const floorY = corners.reduce((total, height) => total + height, 0) / corners.length;
  const baseY = building.raisedBy > 0 ? floorY + building.raisedBy : lowest - FOUNDATION_M;
  return { ...building, floorY, baseY, topY: Math.max(floorY + building.height, lowest + 2) };
}
