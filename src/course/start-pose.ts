import type { Point } from "../geo/projection";
import type { RoadNetwork } from "../world/road-network";
import type { Anchor, CourseDraft, Heading, Route } from "./types";

type Direction = { dirX: number; dirZ: number };
export type StartPose = Point & { edgeId: number; heading: Heading; facing: number };

export function facingAlong({ dirX, dirZ }: Direction, heading: Heading = 1): number {
  return Math.atan2(dirX * heading, -dirZ * heading);
}

export function headingTowards({ dirX, dirZ }: Direction, facing: number): Heading {
  return dirX * Math.sin(facing) - dirZ * Math.cos(facing) >= 0 ? 1 : -1;
}

export function startPoseOf({ edges }: RoadNetwork, { start }: Pick<CourseDraft, "start">, route: Route): StartPose {
  const pose = route.line.at(route.isFree ? route.startS : 0);
  const { x, z } = start ?? pose;
  const edgeId = start?.edgeId ?? route.gates[0].edgeId;
  const facing = facingAlong(pose);
  return { x, z, edgeId, facing, heading: headingTowards(edges[edgeId].line.nearest(pose).point, facing) };
}

export function startAnchorOf({ edges }: RoadNetwork, pose: StartPose): Anchor {
  const { x, z, edgeId } = pose;
  return { x, z, edgeId, s: edges[edgeId].line.nearest(pose).s };
}

export function turnedAround(pose: StartPose): StartPose {
  return { ...pose, heading: pose.heading === 1 ? -1 : 1, facing: pose.facing + Math.PI };
}
