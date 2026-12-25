import buildings from "../config/buildings.json";
import { classifyRings, VectorTile, type VectorTileFeature, type VectorTileLayer } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import type { LatLon } from "../src/geo/projection";
import { surfaceTags } from "../src/world/landscape";
import type { OsmElement, OsmRelation, OsmWay, Tags } from "../src/world/osm";
import { clipRing, type TilePoint } from "./clip-ring";

export type TilePlace = { x: number; y: number; zoom: number };
export type TileShape = { element: OsmWay | OsmRelation; properties: VectorTileFeature["properties"] };
type ShapeKind = "building" | "land";
type TagReader = (feature: VectorTileFeature) => Tags | undefined;

const BUFFER_SHARE = 64 / 4096;
const UNKNOWN_HEIGHT_M = 5;
const COORDINATE_SCALE = 1e6;
const ID_SPAN = 2 ** 26;

const ZONE_LAYER = "landuse";
const WATER_TAGS: Record<string, Tags> = {
  lake: { natural: "water" },
  pond: { natural: "water" },
  river: { natural: "water" },
  dock: { natural: "water" },
  ocean: { natural: "coastline" },
};
const TAGS_BY_LAYER: Record<string, TagReader> = {
  building: buildingTags,
  water: ({ properties }) => WATER_TAGS[String(properties.class)],
  landcover: ({ properties }) => surfaceTags(String(properties.subclass)) ?? surfaceTags(String(properties.class)),
  [ZONE_LAYER]: (feature) => zoneTags(feature) ?? surfaceTags(String(feature.properties.class)),
};

export function readTile(data: Uint8Array, place: TilePlace): OsmElement[] {
  return readLayers(new VectorTile(new PbfReader(data)).layers, place, TAGS_BY_LAYER);
}

export function readZones(data: Uint8Array, place: TilePlace): OsmElement[] {
  return readLayers(new VectorTile(new PbfReader(data)).layers, place, { [ZONE_LAYER]: zoneTags });
}

function readLayers(layers: VectorTile["layers"], place: TilePlace, readers: Record<string, TagReader>): OsmElement[] {
  return Object.entries(readers).flatMap(([name, readTags]) =>
    readShapes(layers[name], place, name === "building" ? "building" : "land", ({ element, feature }) => {
      const tags = readTags(feature);
      return tags && { ...element, tags };
    }),
  );
}

export function readShapes<T>(
  layer: VectorTileLayer | undefined,
  place: TilePlace,
  kind: ShapeKind,
  describe: (shape: TileShape & { feature: VectorTileFeature }) => T | undefined,
): T[] {
  const found: T[] = [];
  if (!layer) return found;
  const fit = kind === "building" ? fitBuilding : clipToTile;
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i);
    const shapes = classifyRings(feature.loadGeometry()).flatMap((rings) => fit(rings, layer.extent));
    for (const rings of shapes) {
      const described = describe({ element: toElement(rings, place, layer.extent), properties: feature.properties, feature });
      if (described) found.push(described);
    }
  }
  return found;
}

function zoneTags({ properties }: VectorTileFeature): Tags | undefined {
  const landuse = String(properties.class);
  return landuse in buildings.zoneDistricts ? { landuse } : undefined;
}

function buildingTags({ properties }: VectorTileFeature): Tags | undefined {
  if (properties.hide_3d) return undefined;
  const height = Number(properties.render_height);
  const minHeight = Number(properties.render_min_height ?? 0);
  return {
    building: "yes",
    ...(height === UNKNOWN_HEIGHT_M ? {} : { height: String(height) }),
    ...(minHeight > 0 ? { min_height: String(minHeight) } : {}),
    ...(properties.colour ? { "building:colour": String(properties.colour) } : {}),
  };
}

export function fitBuilding(rings: TilePoint[][], extent: number): TilePoint[][][] {
  const buffer = extent * BUFFER_SHARE;
  const [outer] = rings;
  const xs = outer.map(({ x }) => x);
  const ys = outer.map(({ y }) => y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const cuts = [
    { isCut: left <= -buffer, reach: right },
    { isCut: top <= -buffer, reach: bottom },
    { isCut: right >= extent + buffer, reach: extent - left },
    { isCut: bottom >= extent + buffer, reach: extent - top },
  ].filter(({ isCut }) => isCut);
  if (cuts.length === 0) {
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    return x >= 0 && y >= 0 && x < extent && y < extent ? [rings] : [];
  }
  const isWholeNextDoor = cuts.some(({ reach }) => reach < buffer);
  return isWholeNextDoor ? [] : clipToTile(rings, extent);
}

function clipToTile(rings: TilePoint[][], extent: number): TilePoint[][][] {
  const [outer, ...holes] = rings.map((ring) => clipRing(ring, extent));
  return outer.length < 3 ? [] : [[outer, ...holes.filter((hole) => hole.length >= 3)]];
}

function toElement(rings: TilePoint[][], { x, y, zoom }: TilePlace, extent: number): OsmWay | OsmRelation {
  const scale = 2 ** zoom;
  const geometries = rings.map((ring) => closed(ring).map((point) => toLatLon(x + point.x / extent, y + point.y / extent, scale)));
  const [first] = rings[0];
  const column = Math.round(x * extent + first.x) % ID_SPAN;
  const id = column * ID_SPAN + (Math.round(y * extent + first.y) % ID_SPAN);
  if (geometries.length === 1) return { type: "way", id, nodes: [], geometry: geometries[0] };
  const members = geometries.map((geometry, i) => ({ type: "way", role: i === 0 ? "outer" : "inner", geometry }));
  return { type: "relation", id, members };
}

function closed(ring: TilePoint[]): TilePoint[] {
  const [first] = ring;
  const last = ring[ring.length - 1];
  return first.x === last.x && first.y === last.y ? ring : [...ring, first];
}

export function toLatLon(column: number, row: number, scale: number): LatLon {
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / scale))) * 180) / Math.PI;
  return { lat: roundCoordinate(lat), lon: roundCoordinate((column / scale) * 360 - 180) };
}

function roundCoordinate(value: number): number {
  return Math.round(value * COORDINATE_SCALE) / COORDINATE_SCALE;
}
