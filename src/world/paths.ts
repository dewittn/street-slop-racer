import settings from "../../config/scenery.json";
import { pointBox } from "../geo/polygon";
import { Polyline } from "../geo/polyline";
import { Projection, type Area } from "../geo/projection";
import { SpatialGrid } from "../geo/spatial-grid";
import { finish, inSteps, type Steps } from "../steps";
import { parseMetres, type OsmElement, type OsmWay, type Tags } from "./osm";
import type { RoadIndex } from "./road-index";
import { clipToSquare } from "./road-network";

export type PathKind = keyof typeof settings.paths.kinds;
export type PathSurface = "asphalt" | "slabs" | "paving" | "gravel";
export type Path = { kind: PathKind; line: Polyline; widthM: number; surface: PathSurface };

const { kinds, surfaces, widestM, besideRoadM, mostBesideRoad, sampleM, leastM } = settings.paths;
const DRAWN_WITH_THE_ROAD = ["sidewalk", "crossing", "traffic_island"];
const PER_STEP = 1000;
const GRID_CELL_M = 25;
const GRID_STEP_M = 4;
const OUT_OF_SIGHT = ["tunnel", "bridge", "indoor", "covered"];

export function readPaths(elements: readonly OsmElement[], area: Area, roads: RoadIndex): Path[] {
  return finish(pathSteps(elements, area, roads));
}

export function* pathSteps(elements: readonly OsmElement[], area: Area, roads: RoadIndex): Steps<Path[]> {
  const projection = new Projection(area);
  const ways = elements.filter((element): element is OsmWay => element.type === "way" && element.tags?.highway !== undefined);
  const paths = yield* inSteps(ways, PER_STEP, ({ geometry, tags = {} }) => {
    const kind = pathKind(tags);
    if (!kind) return [];
    const usual = kinds[kind];
    const widthM = Math.min(widestM, parseMetres(tags.width) || usual.widthM);
    const surface = (surfaces as Record<string, PathSurface>)[tags.surface] ?? (usual.surface as PathSurface);
    return clipToSquare(geometry.map((position) => projection.toLocal(position)), area.size / 2)
      .filter((run) => isLongEnough(run))
      .map((run) => ({ kind, line: new Polyline(run), widthM, surface }))
      .filter((path) => !followsRoad(path, roads));
  });
  return paths.flat();
}

export function gridOfPaths(paths: readonly Path[]): SpatialGrid<Path> {
  const grid = new SpatialGrid<Path>(GRID_CELL_M);
  for (const path of paths) {
    for (const spot of path.line.resampled(GRID_STEP_M)) grid.insert(path, pointBox(spot));
  }
  return grid;
}

export function pathKind(tags: Tags): PathKind | undefined {
  if (tags.area === "yes" || DRAWN_WITH_THE_ROAD.includes(tags.footway)) return undefined;
  if (OUT_OF_SIGHT.some((key) => tags[key] && tags[key] !== "no") || Number(tags.layer) < 0) return undefined;
  const name = tags.highway === "service" ? tags.service : tags.highway;
  return name in kinds ? (name as PathKind) : undefined;
}

function isLongEnough(run: readonly { x: number; z: number }[]): boolean {
  return run.slice(1).reduce((total, { x, z }, i) => total + Math.hypot(x - run[i].x, z - run[i].z), 0) > leastM;
}

function followsRoad({ line }: Path, roads: RoadIndex): boolean {
  const spots = line.resampled(sampleM);
  const beside = spots.filter((spot) => !roads.isClearOfRoads(spot, besideRoadM));
  return beside.length / spots.length > mostBesideRoad;
}
