import text from "../../../config/text/map.json";
import { Projection, type Area } from "../../geo/projection";
import type { Place } from "../../world/api";
import type { RoadNetwork } from "../../world/road-network";
import { shortenStreet } from "../../world/shorten-street";
import { fill } from "../dom";

const HOUSE_NUMBER = /^\d+[\p{L}\d/-]*$/u;

export function searchedName(place: Place | undefined, area: Area): string | undefined {
  if (!place) return undefined;
  const { x, z } = new Projection(area).toLocal(place);
  if (Math.max(Math.abs(x), Math.abs(z)) > area.size / 2) return undefined;
  const [first, second] = place.name.split(", ");
  return second && HOUSE_NUMBER.test(first) ? `${first} ${second}` : first;
}

export function mainStreetsOf({ edges }: RoadNetwork): string | undefined {
  const worth = new Map<string, number>();
  for (const { name, rank, line } of edges) if (name) worth.set(name, (worth.get(name) ?? 0) + rank ** 2 * line.length);
  const [first, second] = [...worth].sort(([, a], [, b]) => b - a).map(([name]) => shortenStreet(name));
  return second ? fill(text.areas.twoStreets, { first, second }) : first;
}

export function pickAreaName(candidates: readonly (string | undefined)[], taken: readonly string[]): string | undefined {
  const names = candidates.filter((name) => name !== undefined && name !== "") as string[];
  const free = names.find((name) => !taken.includes(name));
  if (free || names.length === 0) return free;
  const numbered = (n: number) => fill(text.areas.numbered, { name: names[0], n });
  let n = 2;
  while (taken.includes(numbered(n))) n++;
  return numbered(n);
}
