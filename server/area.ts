import { boundsOf, type Area, type Bounds } from "../src/geo/projection";
import { config } from "./config";
import { HttpError } from "./http-error";

const COORDINATE_DECIMALS = 5;
const MAX_MERCATOR_LATITUDE = 80;

export function parseArea(query: URLSearchParams): Area {
  const lat = readNumber(query, "lat");
  const lon = readNumber(query, "lon");
  const size = readNumber(query, "size");
  if (Math.abs(lat) > MAX_MERCATOR_LATITUDE) throw new HttpError(400, "That latitude is outside the playable range.");
  if (Math.abs(lon) > 180) throw new HttpError(400, "That longitude is not valid.");

  const { minSizeM, maxSizeM } = config.area;
  if (size < minSizeM || size > maxSizeM) {
    throw new HttpError(400, `The square must be between ${minSizeM} and ${maxSizeM} metres wide.`);
  }
  return { lat: roundCoordinate(lat), lon: roundCoordinate(lon), size: Math.round(size) };
}

export function isDetailed({ size }: Area): boolean {
  return size <= config.area.detailedMaxM;
}

export function areaKey(area: Area): string {
  return `${area.lat},${area.lon},${area.size}`;
}

export function overpassBounds(area: Area): string {
  const bounds: Bounds = boundsOf(area);
  return [bounds.south, bounds.west, bounds.north, bounds.east].map((value) => value.toFixed(6)).join(",");
}

function readNumber(query: URLSearchParams, name: string): number {
  const text = query.get(name);
  const value = text === null || text.trim() === "" ? Number.NaN : Number(text);
  if (!Number.isFinite(value)) throw new HttpError(400, `Missing or invalid "${name}".`);
  return value;
}

function roundCoordinate(value: number): number {
  return Number(value.toFixed(COORDINATE_DECIMALS));
}
