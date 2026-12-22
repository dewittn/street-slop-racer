import text from "../../../config/text/map.json";
import type { CourseDraft } from "../../course/types";
import type { RoadEdge, RoadNetwork } from "../../world/road-network";
import { fill } from "../dom";

const STREET_TYPES: Record<string, string> = text.streetTypes;

export function shortenStreetName(name: string): string {
  const words = name.split(" ");
  const last = words[words.length - 1];
  if (words.length < 2 || !(last in STREET_TYPES)) return name;
  return [...words.slice(0, -1), STREET_TYPES[last]].join(" ");
}

export function streetName({ name, kind }: Pick<RoadEdge, "name" | "kind">): string {
  if (name) return shortenStreetName(name);
  return kind === "service" ? text.names.service : text.names.unnamed;
}

export function defaultCourseName(network: RoadNetwork, { start, finish, stops, isCircuit, isOpen }: CourseDraft): string {
  if (!start) return text.build.title;
  const nameAt = (edgeId: number) => streetName(network.edges[edgeId]);
  const from = nameAt(start.edgeId);
  if (isCircuit) {
    const stop = stops.map(({ edgeId }) => nameAt(edgeId)).find((name) => name !== from);
    return fill(stop ? text.names.circuit : text.names.sameStreetCircuit, { start: from, stop: stop ?? "" });
  }
  const to = finish ? nameAt(finish.edgeId) : from;
  const names = isOpen ? text.names.open : text.names.direct;
  return fill(to === from ? names.sameStreet : names.twoStreets, { start: from, finish: to });
}
