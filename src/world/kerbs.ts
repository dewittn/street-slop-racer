import settings from "../../config/parking.json";
import type { DrivingSide } from "./city";
import { laneWidth, type RoadEdge } from "./road-network";

export type KerbParking = { offset: number; sides: readonly (1 | -1)[] };

export const PARKED_HALF_WIDTH_M = 0.95;
const { streets, leastRoomM, kerbGapM, clearRoadM } = settings.kerb;

export function kerbParkingOn(edge: RoadEdge, drivingSide: DrivingSide): KerbParking | undefined {
  const lanes = edge.lanesForward + edge.lanesBackward;
  const room = edge.halfWidth - (laneWidth(edge) * lanes) / 2;
  if (!streets.includes(edge.kind) || room < leastRoomM || !edge.hasSidewalk || edge.isBridge || edge.isRamp || edge.isHighway) return undefined;
  const offset = edge.halfWidth - kerbGapM - PARKED_HALF_WIDTH_M;
  const hasRoomForTwo = (offset - PARKED_HALF_WIDTH_M) * 2 >= clearRoadM;
  return { offset, sides: hasRoomForTwo ? [1, -1] : [drivingSide === "right" ? 1 : -1] };
}

export function clearHalfWidth(edge: RoadEdge, drivingSide: DrivingSide): number {
  const parking = kerbParkingOn(edge, drivingSide);
  return parking ? parking.offset - PARKED_HALF_WIDTH_M : edge.halfWidth;
}
