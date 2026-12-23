import settings from "../../config/areas.json";
import { Projection, type Area } from "../geo/projection";

export function isSameArea(a: Area, b: Area): boolean {
  return a.size === b.size && distanceBetween(a, b) < a.size * settings.sameAreaShare;
}

export function isSameSquare(a: Area, b: Area): boolean {
  return a.lat === b.lat && a.lon === b.lon && a.size === b.size;
}

export function closestArea<T extends { area: Area }>(candidates: readonly T[], area: Area): T | undefined {
  const matches = candidates.filter((candidate) => isSameArea(candidate.area, area));
  return matches.sort((a, b) => distanceBetween(a.area, area) - distanceBetween(b.area, area))[0];
}

function distanceBetween(a: Area, b: Area): number {
  const { x, z } = new Projection(a).toLocal(b);
  return Math.hypot(x, z);
}
