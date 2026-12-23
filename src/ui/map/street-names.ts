import text from "../../../config/text/map.json";
import type { CourseDraft } from "../../course/types";
import type { RoadEdge, RoadNetwork } from "../../world/road-network";
import { fill } from "../dom";
import { shortenStreet } from "../../world/shorten-street";

export function streetName({ name, kind }: Pick<RoadEdge, "name" | "kind">): string {
  if (name) return shortenStreet(name);
  return kind === "service" ? text.names.service : text.names.unnamed;
}

export function defaultCourseName(network: RoadNetwork, { start, finish, stops, isCircuit, isOpen, isFree }: CourseDraft): string {
  if (!start) return isFree ? text.names.free.anywhere : text.build.title;
  const nameAt = (edgeId: number) => streetName(network.edges[edgeId]);
  const from = nameAt(start.edgeId);
  if (isFree) return fill(text.names.free.fromStreet, { start: from });
  if (isCircuit) {
    const stop = stops.map(({ edgeId }) => nameAt(edgeId)).find((name) => name !== from);
    return fill(stop ? text.names.circuit : text.names.sameStreetCircuit, { start: from, stop: stop ?? "" });
  }
  const to = finish ? nameAt(finish.edgeId) : from;
  const names = isOpen ? text.names.open : text.names.direct;
  return fill(to === from ? names.sameStreet : names.twoStreets, { start: from, finish: to });
}
