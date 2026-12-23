import settings from "../../config/buildings.json";
import { boxOf, isInsidePolygon, pointBox, signedArea, type Polygon } from "../geo/polygon";
import type { Point, Projection } from "../geo/projection";
import { SpatialGrid } from "../geo/spatial-grid";
import { polygonsOf, type OsmData } from "./osm";

export type District = Exclude<keyof typeof settings.districts, "unknown">;
export type Lot = { center: Point; district?: District };

type Zone = Polygon & { district: District; areaM2: number };

const ZONE_CELL_M = 200;
const { reachM, minLots, minShare } = settings.neighbours;

export class ZoneMap {
  readonly #zones = new SpatialGrid<Zone>(ZONE_CELL_M);

  constructor(data: OsmData, projection: Projection) {
    const districts = settings.zoneDistricts as Record<string, District>;
    for (const element of data.elements) {
      if (element.type === "node" || element.tags?.building) continue;
      const district = districts[element.tags?.landuse ?? ""];
      if (!district) continue;
      for (const polygon of polygonsOf(element, projection)) {
        this.#zones.insert({ ...polygon, district, areaM2: Math.abs(signedArea(polygon.ring)) }, boxOf(polygon.ring));
      }
    }
  }

  at(point: Point): District | undefined {
    let smallest: Zone | undefined;
    this.#zones.forEachNear(point.x, point.z, 0, (zone) => {
      if (smallest && smallest.areaM2 <= zone.areaM2) return;
      if (isInsidePolygon(point, zone)) smallest = zone;
    });
    return smallest?.district;
  }
}

export class Neighbours {
  readonly #lots = new SpatialGrid<Lot>(reachM);

  constructor(lots: readonly Lot[]) {
    for (const lot of lots) this.#lots.insert(lot, pointBox(lot.center));
  }

  around({ x, z }: Point): District | undefined {
    const counts = new Map<District | undefined, number>();
    let total = 0;
    this.#lots.forEachNear(x, z, reachM, ({ center, district }) => {
      const away = Math.hypot(center.x - x, center.z - z);
      if (away === 0 || away > reachM) return;
      total++;
      counts.set(district, (counts.get(district) ?? 0) + 1);
    });
    if (total < minLots) return undefined;
    return [...counts].find(([district, count]) => district && count / total > minShare)?.[0];
  }
}
