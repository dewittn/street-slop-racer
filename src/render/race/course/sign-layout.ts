import tuning from "../../../../config/street-signs.json";
import type { Point } from "../../../geo/projection";
import type { CrossStreet } from "../../../world/cross-streets";

type Spot = Point & { y: number };
export type Hang = "left" | "right" | "middle";
export type Viewer = Spot & { forward: Point; tilt: number; tanHalfFov: number };
export type SignShape = {
  at: Spot;
  hang: Hang;
  metres: number;
  aspect: number;
  leastShare: number;
  isLeaving: boolean;
  isHeldBack: boolean;
};
export type SignPose = Spot & { width: number; height: number; isHeldBack: boolean };

type Box = { left: number; bottom: number; width: number; height: number };

const { drawnAtM, clearanceM, kerbGapM, plateM, highest, gap, roomToReturn } = tuning;
const NEAREST_M = 1;
const OUTWARD: Record<Hang, number> = { left: -1, middle: 0, right: 1 };

export function hangFor({ side }: Pick<CrossStreet, "side">, others: readonly Hang[]): Hang {
  if (side === "ahead") return "middle";
  if (side !== "both") return side;
  const count = (hang: Hang) => others.filter((other) => other === hang).length;
  return count("left") < count("right") ? "left" : "right";
}

export function layOutSigns(signs: readonly SignShape[], viewer: Viewer): SignPose[] {
  const poses: SignPose[] = [];
  const taken: Box[] = [];
  const nearestFirst = signs.map((sign, index) => ({ sign, index })).sort((a, b) => a.sign.metres - b.sign.metres);
  for (const { sign, index } of nearestFirst) {
    const box = boxOf(sign, viewer);
    const room = sign.isHeldBack ? roomToReturn : gap;
    const isHeldBack = !sign.isLeaving && taken.some((other) => overlaps(box, other, room));
    if (!sign.isLeaving && !isHeldBack) taken.push(box);
    poses[index] = { ...poseOf(box, viewer), isHeldBack };
  }
  return poses;
}

function boxOf({ at, hang, aspect, leastShare }: SignShape, { x, y, z, forward, tilt, tanHalfFov }: Viewer): Box {
  const [awayX, awayZ] = [at.x - x, at.z - z];
  const depth = Math.max(NEAREST_M, awayX * forward.x + awayZ * forward.z);
  const height = Math.max(plateM / depth, leastShare * 2 * tanHalfFov);
  const width = height * aspect;
  const inner = (awayZ * forward.x - awayX * forward.z + OUTWARD[hang] * kerbGapM) / depth;
  const ceiling = tilt + highest * tanHalfFov;
  const bottom = Math.min((at.y + clearanceM - y) / depth, ceiling - height);
  return { left: inner + ((OUTWARD[hang] - 1) * width) / 2, bottom, width, height };
}

function overlaps(a: Box, b: Box, room: number): boolean {
  const isApartSideways = a.left > b.left + b.width + room || b.left > a.left + a.width + room;
  const isApartUpright = a.bottom > b.bottom + b.height + room || b.bottom > a.bottom + a.height + room;
  return !isApartSideways && !isApartUpright;
}

function poseOf({ left, bottom, width, height }: Box, { x, y, z, forward }: Viewer): Omit<SignPose, "isHeldBack"> {
  const aside = left + width / 2;
  return {
    x: x + (forward.x - forward.z * aside) * drawnAtM,
    y: y + (bottom + height / 2) * drawnAtM,
    z: z + (forward.z + forward.x * aside) * drawnAtM,
    width: width * drawnAtM,
    height: height * drawnAtM,
  };
}
