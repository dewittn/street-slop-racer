import settings from "../../config/bridges.json";
import type { Contact, SampledEdge, SurfaceContacts } from "./surface-contacts";
import type { RoadEdge, RoadNetwork } from "./road-network";

const { leastLaneM, leastWidthM, fitShare } = settings.carriageway;
const PARALLEL_COSINE = 0.7;

export function separateCarriageways(network: RoadNetwork, contacts: SurfaceContacts): RoadNetwork {
  const edges = network.edges.map((edge) => {
    const sampled = edge.isHighway ? contacts.of(edge.id) : undefined;
    return sampled ? { ...edge, halfWidth: fittedHalfWidth(edge, sampled) } : edge;
  });
  return { ...network, edges };
}

export function isApart(edge: RoadEdge, cosine: number, { edge: other, isJoined, isAcross }: Contact): boolean {
  if (edge.isHighway && other.isHighway && edge.isOneway && other.isOneway && cosine < -PARALLEL_COSINE) return true;
  return !isJoined && !isAcross && Math.abs(cosine) > PARALLEL_COSINE;
}

function fittedHalfWidth(edge: RoadEdge, { poses, contacts }: SampledEdge): number {
  const overlaps = poses.map(({ dirX, dirZ }, i) =>
    contacts[i].reduce((widest, contact) => {
      const { edge: other, s, gap } = contact;
      const there = other.line.at(s);
      if (!other.isHighway || !isApart(edge, dirX * there.dirX + dirZ * there.dirZ, contact)) return widest;
      return Math.max(widest, edge.halfWidth + other.halfWidth - gap);
    }, 0),
  );
  const usual = overlaps.sort((a, b) => a - b)[Math.floor((overlaps.length - 1) * fitShare)];
  const lanes = edge.lanesForward + edge.lanesBackward;
  const least = Math.max(leastWidthM, lanes * leastLaneM) / 2;
  return Math.max(Math.min(edge.halfWidth, least), edge.halfWidth - usual / 2);
}
