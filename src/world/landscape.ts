import settings from "../../config/scenery.json";
import { signedArea, type Polygon } from "../geo/polygon";
import { Projection, type Area, type Point } from "../geo/projection";
import { polygonsOf, type OsmData, type Tags } from "./osm";

export type SurfaceKind = keyof typeof settings.ground;
export type Surface = Polygon & { kind: SurfaceKind };
export type Landscape = { surfaces: Surface[]; trees: Point[]; hasCoastline: boolean };

const KIND_BY_TAG: Record<string, Record<string, SurfaceKind>> = {
  leisure: { park: "park", garden: "garden", pitch: "pitch", track: "pitch", playground: "grass", golf_course: "grass" },
  landuse: {
    grass: "grass",
    forest: "wood",
    recreation_ground: "grass",
    cemetery: "park",
    meadow: "meadow",
    village_green: "park",
    allotments: "garden",
    flowerbed: "garden",
    orchard: "garden",
    plant_nursery: "garden",
    farmland: "meadow",
    railway: "meadow",
    bus_station: "court",
  },
  natural: {
    water: "water",
    wood: "wood",
    beach: "sand",
    sand: "sand",
    scrub: "scrub",
    heath: "scrub",
    shrubbery: "scrub",
    grassland: "meadow",
    wetland: "meadow",
  },
  waterway: { riverbank: "water" },
};

export function buildLandscape(data: OsmData, area: Area): Landscape {
  const projection = new Projection(area);
  const landscape: Landscape = { surfaces: [], trees: [], hasCoastline: false };
  for (const element of data.elements) {
    const tags = element.tags ?? {};
    if (element.type === "node") {
      if (tags.natural === "tree") landscape.trees.push(projection.toLocal(element));
      continue;
    }
    if (tags.natural === "coastline") landscape.hasCoastline = true;
    const kind = surfaceKind(tags);
    if (!kind || tags.building) continue;
    landscape.surfaces.push(...polygonsOf(element, projection).map((polygon) => ({ ...polygon, kind: fittedKind(kind, polygon) })));
  }
  return landscape;
}

export function surfaceKind(tags: Tags): SurfaceKind | undefined {
  for (const [key, kinds] of Object.entries(KIND_BY_TAG)) {
    const kind = kinds[tags[key]];
    if (kind) return kind;
  }
  return undefined;
}

export function surfaceTags(value: string): Tags | undefined {
  const key = Object.keys(KIND_BY_TAG).find((name) => value in KIND_BY_TAG[name]);
  return key ? { [key]: value } : undefined;
}

function fittedKind(kind: SurfaceKind, { ring }: Polygon): SurfaceKind {
  return kind === "pitch" && Math.abs(signedArea(ring)) < settings.courtMaxM2 ? "court" : kind;
}
