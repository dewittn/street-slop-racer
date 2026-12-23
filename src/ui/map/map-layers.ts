import type { AddLayerObject, MapOptions } from "maplibre-gl";
import type { Route } from "../../course/types";
import { boundsOf, Projection, type Area, type Point } from "../../geo/projection";
import type { RoadEdge, RoadNetwork } from "../../world/road-network";
import { shortenStreet } from "../../world/shorten-street";
import settings from "../../../config/map.json";

export type BaseStyle = Exclude<NonNullable<MapOptions["style"]>, string>;
export type SourceName = "mask" | "streets" | "closures" | "hover" | "route";
export type MapColors = Record<
  "land" | "park" | "water" | "building" | "asphalt" | "street" | "white" | "yellow" | "orange" | "green",
  string
>;

type Expression = ["interpolate", ...unknown[]];

export const SOURCES: readonly SourceName[] = ["mask", "streets", "closures", "hover", "route"];
export const ARROW_IMAGE = "route-arrow";
export const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

const PIXELS_PER_METRE_AT_ZOOM_0 = 512 / (2 * Math.PI * 6378137);
const LOW_ZOOM = 12;
const STREET_ZOOM = 14;
const HIGH_ZOOM = 20;
const OVERVIEW_WIDTH_PX = ["interpolate", ["linear"], ["get", "rank"], 0, 0.3, 2, 0.8, 3, 1.5, 6, 3];
const ROUTE_WIDTH_M = 6;
const HINT_WIDTH_M = 2.4;
const HINT_DASHES = [2.6, 2.2];
const IS_HINT = ["get", "isHint"];
const IS_COURSE = ["!", IS_HINT];
const HIGHWAY_LABEL = /^(highway-name|highway-shield|road_shield)/;
const HIGHWAY_SHIELD = /shield/;
const HAS_SHIELD = ["has", "ref_length"];
const LAYER_CONDITIONS: Partial<Record<string, unknown[]>> = { park: ["!", ["in", "historic", ["get", "class"]]] };

const TINTS: Partial<Record<string, [property: string, color: keyof MapColors]>> = {
  background: ["background-color", "land"],
  landuse_residential: ["fill-color", "land"],
  park: ["fill-color", "park"],
  landcover_wood: ["fill-color", "park"],
  water: ["fill-color", "water"],
  waterway: ["line-color", "water"],
  building: ["fill-color", "building"],
};

export function pixelsPerMetre(lat: number, zoom: number): number {
  return (PIXELS_PER_METRE_AT_ZOOM_0 * 2 ** zoom) / Math.cos((lat * Math.PI) / 180);
}

export function zoomForPixelsPerMetre(lat: number, scale: number): number {
  return Math.log2((scale * Math.cos((lat * Math.PI) / 180)) / PIXELS_PER_METRE_AT_ZOOM_0);
}

export function tintBaseStyle(style: BaseStyle, colors: MapColors): BaseStyle {
  const layers = style.layers.map((layer) => {
    const condition = HIGHWAY_SHIELD.test(layer.id) ? HAS_SHIELD : LAYER_CONDITIONS[layer.id];
    const filter = condition && "filter" in layer ? { filter: ["all", condition, layer.filter] } : {};
    const tint = TINTS[layer.id];
    const paint = tint ? { paint: { ...layer.paint, [tint[0]]: colors[tint[1]] } } : {};
    return { ...layer, ...filter, ...paint };
  });
  return { ...style, layers: layers as BaseStyle["layers"] };
}

export function plainStyle(colors: MapColors): BaseStyle {
  return {
    version: 8,
    glyphs: settings.glyphsUrl,
    sources: {},
    layers: [{ id: "background", type: "background", paint: { "background-color": colors.land } }],
  };
}

export function isStreetLabel(layerId: string): boolean {
  return HIGHWAY_LABEL.test(layerId);
}

type WidthLimits = { extraPx?: number; minPx?: number };

function groundWidth(metres: number | "width", limits: WidthLimits = {}): Expression {
  return widthBetween([LOW_ZOOM, widthAt(LOW_ZOOM, metres, limits)], [HIGH_ZOOM, widthAt(HIGH_ZOOM, metres, limits)]);
}

function streetWidth(overviewExtraPx: number, limits: WidthLimits): Expression {
  return widthBetween(
    [LOW_ZOOM, ["+", overviewExtraPx, OVERVIEW_WIDTH_PX]],
    [STREET_ZOOM, widthAt(STREET_ZOOM, "width", limits)],
    [HIGH_ZOOM, widthAt(HIGH_ZOOM, "width", limits)],
  );
}

function widthBetween(...stops: [zoom: number, width: unknown][]): Expression {
  return ["interpolate", ["exponential", 2], ["zoom"], ...stops.flat()];
}

function widthAt(zoom: number, metres: number | "width", { extraPx = 0, minPx = 1 }: WidthLimits): unknown {
  const base = metres === "width" ? ["get", "width"] : ["*", ["get", "scale"], metres];
  return ["+", extraPx, ["max", minPx, ["*", base, PIXELS_PER_METRE_AT_ZOOM_0 * 2 ** zoom]]];
}

export function courseLayers(colors: MapColors): AddLayerObject[] {
  const round = { "line-cap": "round", "line-join": "round" };
  const layers = [
    { id: "mask", type: "fill", source: "mask", paint: { "fill-color": colors.asphalt, "fill-opacity": 0.5 } },
    line("streets-kerb", "streets", colors.white, streetWidth(0.6, { extraPx: 3, minPx: 2.5 }), round),
    line("streets", "streets", colors.street, streetWidth(0, { minPx: 2.5 }), round),
    line("closures", "closures", colors.asphalt, groundWidth("width", { extraPx: 3, minPx: 4 }), {}),
    line("closures-dashes", "closures", colors.orange, groundWidth("width", { extraPx: 1, minPx: 3.5 }), {}, [1.1, 0.7]),
    { ...line("route-casing", "route", colors.asphalt, groundWidth(ROUTE_WIDTH_M, { extraPx: 4, minPx: 5 }), round), filter: IS_COURSE },
    { ...line("route", "route", colors.yellow, groundWidth(ROUTE_WIDTH_M, { minPx: 5 }), round), filter: IS_COURSE },
    { ...line("route-hint", "route", colors.yellow, groundWidth(HINT_WIDTH_M, { minPx: 2.5 }), {}, HINT_DASHES), filter: IS_HINT },
    line("hover", "hover", ["get", "color"], groundWidth("width", { extraPx: 5, minPx: 4 }), round),
    {
      id: "route-arrows",
      type: "symbol",
      source: "route",
      filter: IS_COURSE,
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 74,
        "icon-image": ARROW_IMAGE,
        "icon-size": ["interpolate", ["linear"], ["zoom"], 13, 0.34, 17, 0.62],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    },
    streetLabels(colors),
  ];
  return layers as AddLayerObject[];
}

function line(id: string, source: SourceName, color: unknown, width: Expression, layout: object, dashes?: number[]): object {
  const paint = { "line-color": color, "line-width": width, ...(dashes ? { "line-dasharray": dashes } : {}) };
  return { id, type: "line", source, layout, paint };
}

function streetLabels(colors: MapColors): object {
  return {
    id: "street-labels",
    type: "symbol",
    source: "streets",
    filter: ["!=", ["get", "name"], ""],
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 260,
      "text-field": ["get", "name"],
      "text-font": [settings.labelFont],
      "text-size": ["interpolate", ["linear"], ["zoom"], 13, 9, 17, 15],
      "text-letter-spacing": 0.02,
    },
    paint: { "text-color": colors.white, "text-halo-color": colors.street, "text-halo-width": 1.8 },
  };
}

export class MapShapes {
  readonly #projection: Projection;
  readonly #area: Area;
  readonly #scale: number;

  constructor(area: Area) {
    this.#area = area;
    this.#projection = new Projection(area);
    this.#scale = 1 / Math.cos((area.lat * Math.PI) / 180);
  }

  mask(): GeoJSON.FeatureCollection {
    const { south, west, north, east } = boundsOf(this.#area);
    const world = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
    const square = [[west, south], [west, north], [east, north], [east, south], [west, south]];
    return collect([{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [world, square] } }]);
  }

  streets(network: RoadNetwork): GeoJSON.FeatureCollection {
    return collect([...network.edges].sort((a, b) => a.rank - b.rank).map((edge) => this.#street(edge)));
  }

  street(edge: RoadEdge, color: string): GeoJSON.FeatureCollection {
    return collect([this.#street(edge, { color })]);
  }

  closures(network: RoadNetwork, closedEdges: Set<number>): GeoJSON.FeatureCollection {
    return collect([...closedEdges].map((id) => this.#street(network.edges[id])));
  }

  route(route: Route | undefined): GeoJSON.FeatureCollection {
    if (!route) return EMPTY;
    return collect([this.#line(route.line.points, { scale: this.#scale, isHint: route.isOpen })]);
  }

  #street(edge: RoadEdge, extra: Record<string, string> = {}): GeoJSON.Feature {
    const width = edge.halfWidth * 2 * this.#scale;
    return this.#line(edge.line.points, { name: shortenStreet(edge.name), rank: edge.rank, width, ...extra });
  }

  #line(points: readonly Point[], properties: GeoJSON.GeoJsonProperties): GeoJSON.Feature {
    const coordinates = points.map((point) => {
      const { lat, lon } = this.#projection.toLatLon(point);
      return [lon, lat];
    });
    return { type: "Feature", properties, geometry: { type: "LineString", coordinates } };
  }
}

function collect(features: GeoJSON.Feature[]): GeoJSON.FeatureCollection {
  return { type: "FeatureCollection", features };
}

export function drawArrow(color: string): ImageData {
  const size = 48;
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser can't draw the route arrows.");
  context.strokeStyle = color;
  context.lineWidth = 9;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.beginPath();
  context.moveTo(17, 10);
  context.lineTo(33, 24);
  context.lineTo(17, 38);
  context.stroke();
  return context.getImageData(0, 0, size, size);
}
