import type { LatLon } from "../../src/geo/projection";

export type UtmPlace = { east: number; north: number };

const RADIUS_M = 6378137;
const FLATTENING = 1 / 298.257223563;
const SCALE = 0.9996;
const FALSE_EAST_M = 500_000;
const FALSE_NORTH_M = 10_000_000;
const DEGREES = Math.PI / 180;
const ZONE_DEGREES = 6;
const N = FLATTENING / (2 - FLATTENING);
const MERIDIAN_RADIUS_M = (RADIUS_M / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64);
const SERIES = [N / 2 - (2 * N ** 2) / 3 + (5 * N ** 3) / 16, (13 * N ** 2) / 48 - (3 * N ** 3) / 5, (61 * N ** 3) / 240];
const ECCENTRICITY = (2 * Math.sqrt(N)) / (1 + N);

export function toUtm({ lat, lon }: LatLon, epsg: number): UtmPlace {
  const zone = epsg % 100;
  const isSouth = Math.floor(epsg / 100) === 327;
  const sine = Math.sin(lat * DEGREES);
  const away = (lon - (zone * ZONE_DEGREES - 183)) * DEGREES;
  const t = Math.sinh(Math.atanh(sine) - ECCENTRICITY * Math.atanh(ECCENTRICITY * sine));
  const xi = Math.atan2(t, Math.cos(away));
  const eta = Math.asinh(Math.sin(away) / Math.hypot(t, Math.cos(away)));
  let [north, east] = [xi, eta];
  SERIES.forEach((share, i) => {
    const turn = 2 * (i + 1);
    north += share * Math.sin(turn * xi) * Math.cosh(turn * eta);
    east += share * Math.cos(turn * xi) * Math.sinh(turn * eta);
  });
  return {
    east: FALSE_EAST_M + SCALE * MERIDIAN_RADIUS_M * east,
    north: (isSouth ? FALSE_NORTH_M : 0) + SCALE * MERIDIAN_RADIUS_M * north,
  };
}
