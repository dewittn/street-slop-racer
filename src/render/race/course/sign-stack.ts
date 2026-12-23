import tuning from "../../../../config/street-signs.json";
import type { Point } from "../../../geo/projection";
import type { CrossStreet } from "../../../world/cross-streets";

type Spot = Point & { y: number };
export type Viewer = Spot & { tilt: number; tanHalfFov: number };
export type SignShape = { at: Spot; side: CrossStreet["side"]; metres: number; aspect: number; leastShare: number };
export type SignPose = Spot & { width: number; height: number };

const { drawnAtM, clearanceM, plateM, highest, stackGap, sideGap } = tuning;
const NEAREST_M = 1;

export function stackSigns(signs: readonly SignShape[], viewer: Viewer): SignPose[] {
  const poses: SignPose[] = [];
  const farthestFirst = signs.map((sign, index) => ({ sign, index })).sort((a, b) => b.sign.metres - a.sign.metres);
  const ceiling = viewer.tilt + highest * viewer.tanHalfFov;
  let shelf = -Infinity;
  let shelfTop = -Infinity;
  let metres = Infinity;
  for (const { sign, index } of farthestFirst) {
    const { at, side, aspect, leastShare } = sign;
    const [awayX, awayZ] = [at.x - viewer.x, at.z - viewer.z];
    const away = Math.max(NEAREST_M, Math.hypot(awayX, awayZ));
    const height = Math.max(plateM / away, leastShare * 2 * viewer.tanHalfFov);
    if (sign.metres < metres) shelf = shelfTop + stackGap;
    metres = sign.metres;
    const overRoad = (at.y + clearanceM - viewer.y) / away;
    const bottom = Math.max(shelf, Math.min(overRoad, ceiling - height));
    shelfTop = Math.max(shelfTop, bottom + height);
    const width = height * aspect;
    const aside = sideways(side, signs, sign.metres) * (width / 2 + sideGap);
    const reach = Math.min(away, drawnAtM);
    const [dirX, dirZ] = [awayX / away, awayZ / away];
    poses[index] = {
      x: viewer.x + (dirX - dirZ * aside) * reach,
      y: viewer.y + (bottom + height / 2) * reach,
      z: viewer.z + (dirZ + dirX * aside) * reach,
      width: width * reach,
      height: height * reach,
    };
  }
  return poses;
}

function sideways(side: CrossStreet["side"], signs: readonly SignShape[], metres: number): number {
  const isPair = signs.some((other) => other.metres === metres && other.side !== side && other.side !== "ahead");
  if (side === "left") return isPair ? -1 : 0;
  return side === "right" && isPair ? 1 : 0;
}
