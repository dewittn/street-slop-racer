import { Polyline } from "../geo/polyline";
import { roadOnward, type RoadLeg, type RoadPlace } from "../world/cross-streets";
import type { RoadNetwork } from "../world/road-network";

export type StartStreet = { line: Polyline; startS: number; edgeIds: number[] };
type Room = { closedEdges: ReadonlySet<number>; gridM: number };

export function startStreet(network: RoadNetwork, { edge, s, isForward }: RoadPlace, { closedEdges, gridM }: Room): StartStreet {
  const { length } = edge.line;
  const onEdgeM = isForward ? s : length - s;
  const behind = legsOnward(network, { edge, isForward: !isForward }, closedEdges, gridM - onEdgeM);
  const behindM = onEdgeM + lengthOf(behind);
  const ahead = legsOnward(network, { edge, isForward }, closedEdges, gridM - behindM - (length - onEdgeM));
  const legs = [...behind.map(turnedRound).reverse(), { edge, isForward }, ...ahead];
  const line = new Polyline(legs.flatMap(pointsOf));
  return { line, startS: Math.max(behindM, Math.min(gridM, line.length)), edgeIds: legs.map((leg) => leg.edge.id) };
}

function legsOnward(network: RoadNetwork, from: RoadLeg, closedEdges: ReadonlySet<number>, metres: number): RoadLeg[] {
  const legs: RoadLeg[] = [];
  const seen = new Set([from.edge]);
  let last = from;
  while (lengthOf(legs) < metres) {
    const next = roadOnward(network, last, closedEdges);
    if (!next || seen.has(next.edge)) break;
    seen.add(next.edge);
    legs.push(next);
    last = next;
  }
  return legs;
}

function lengthOf(legs: readonly RoadLeg[]): number {
  return legs.reduce((total, { edge }) => total + edge.line.length, 0);
}

function turnedRound({ edge, isForward }: RoadLeg): RoadLeg {
  return { edge, isForward: !isForward };
}

function pointsOf({ edge: { line }, isForward }: RoadLeg) {
  return isForward ? line.points : line.reversed().points;
}
