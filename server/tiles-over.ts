import { boundsOf, toTilePosition, type Area } from "../src/geo/projection";
import type { TilePlace } from "./tile-scenery";

export function tilesOver(area: Area, zoom: number): TilePlace[] {
  const { north, south, east, west } = boundsOf(area);
  const first = toTilePosition({ lat: north, lon: west }, zoom);
  const last = toTilePosition({ lat: south, lon: east }, zoom);
  const places: TilePlace[] = [];
  for (let y = Math.floor(first.y); y <= Math.floor(last.y); y++) {
    for (let x = Math.floor(first.x); x <= Math.floor(last.x); x++) places.push({ x, y, zoom });
  }
  return places;
}
