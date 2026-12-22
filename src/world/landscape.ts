import { Projection, type Area, type Point } from "../geo/projection";
import type { Polygon } from "../geo/polygon";
import { polygonsOf, type OsmData, type Tags } from "./osm";

export type SurfaceKind = "grass" | "wood" | "water" | "sand";
export type Surface = Polygon & { kind: SurfaceKind };
export type Landscape = { surfaces: Surface[]; trees: Point[]; hasCoastline: boolean };

const KIND_BY_TAG: Record<string, Record<string, SurfaceKind>> = {
  leisure: { park: "grass", garden: "grass", pitch: "grass", playground: "sand", golf_course: "grass" },
  landuse: {
    grass: "grass",
    forest: "wood",
    recreation_ground: "grass",
    cemetery: "grass",
    meadow: "grass",
    village_green: "grass",
  },
  natural: { water: "water", wood: "wood", beach: "sand", scrub: "grass", grassland: "grass" },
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
    landscape.surfaces.push(...polygonsOf(element, projection).map((polygon) => ({ ...polygon, kind })));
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
