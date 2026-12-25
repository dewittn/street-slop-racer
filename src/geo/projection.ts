export type LatLon = { lat: number; lon: number };
export type Area = LatLon & { size: number };
export type Bounds = { south: number; west: number; north: number; east: number };
export type Point = { x: number; z: number };

const METRES_PER_DEGREE = (6378137 * Math.PI) / 180;

export class Projection {
  readonly #origin: LatLon;
  readonly #lonScale: number;

  constructor(origin: LatLon) {
    this.#origin = origin;
    this.#lonScale = METRES_PER_DEGREE * Math.cos((origin.lat * Math.PI) / 180);
  }

  toLocal({ lat, lon }: LatLon): Point {
    return { x: (lon - this.#origin.lon) * this.#lonScale, z: (this.#origin.lat - lat) * METRES_PER_DEGREE };
  }

  toLatLon({ x, z }: Point): LatLon {
    return { lat: this.#origin.lat - z / METRES_PER_DEGREE, lon: this.#origin.lon + x / this.#lonScale };
  }
}

export function widened(area: Area, marginM: number): Area {
  return { ...area, size: area.size + marginM * 2 };
}

export function boundsOf(area: Area): Bounds {
  const projection = new Projection(area);
  const half = area.size / 2;
  const northWest = projection.toLatLon({ x: -half, z: -half });
  const southEast = projection.toLatLon({ x: half, z: half });
  return { south: southEast.lat, west: northWest.lon, north: northWest.lat, east: southEast.lon };
}

export function toTilePosition({ lat, lon }: LatLon, zoom: number): { x: number; y: number } {
  const scale = 2 ** zoom;
  const latitude = (lat * Math.PI) / 180;
  return {
    x: ((lon + 180) / 360) * scale,
    y: ((1 - Math.asinh(Math.tan(latitude)) / Math.PI) / 2) * scale,
  };
}
