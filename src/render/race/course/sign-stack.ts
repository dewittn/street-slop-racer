import tuning from "../../../../config/street-signs.json";
import type { Point } from "../../../geo/projection";
import type { CrossStreet } from "../../../world/cross-streets";

type Spot = Point & { y: number };
export type Viewer = Spot & { tilt: number; tanHalfFov: number };
export type SignShape = { at: Spot; side: CrossStreet["side"]; metres: number; aspect: number; leastShare: number };
export type SignPose = Spot & { width: number; height: number };

type Sized = { index: number; sign: SignShape; dirX: number; dirZ: number; away: number; height: number };

const { drawnAtM, clearanceM, plateM, highest, stackGap, sideGap } = tuning;
const NEAREST_M = 1;
const LEFT_TO_RIGHT: readonly CrossStreet["side"][] = ["left", "both", "ahead", "right"];

export function stackSigns(signs: readonly SignShape[], viewer: Viewer): SignPose[] {
  const poses: SignPose[] = [];
  const ceiling = viewer.tilt + highest * viewer.tanHalfFov;
  let shelf = -Infinity;
  for (const row of rowsOf(signs, viewer)) {
    const height = Math.max(...row.map((sign) => sign.height));
    const overRoad = Math.max(...row.map(({ sign, away }) => (sign.at.y + clearanceM - viewer.y) / away));
    const bottom = Math.max(shelf, Math.min(overRoad, ceiling - height));
    shelf = bottom + height + stackGap;
    const widths = row.map((sign) => sign.height * sign.sign.aspect);
    let left = -(widths.reduce((total, width) => total + width, 0) + sideGap * (row.length - 1)) / 2;
    row.forEach((sign, i) => {
      poses[sign.index] = poseOf(sign, viewer, left + widths[i] / 2, bottom);
      left += widths[i] + sideGap;
    });
  }
  return poses;
}

function rowsOf(signs: readonly SignShape[], viewer: Viewer): Sized[][] {
  const rows = new Map<number, Sized[]>();
  signs.forEach((sign, index) => {
    const [awayX, awayZ] = [sign.at.x - viewer.x, sign.at.z - viewer.z];
    const away = Math.max(NEAREST_M, Math.hypot(awayX, awayZ));
    const height = Math.max(plateM / away, sign.leastShare * 2 * viewer.tanHalfFov);
    const row = rows.get(sign.metres) ?? [];
    row.push({ index, sign, dirX: awayX / away, dirZ: awayZ / away, away, height });
    rows.set(sign.metres, row);
  });
  const farthestFirst = [...rows].sort(([a], [b]) => b - a).map(([, row]) => row);
  return farthestFirst.map((row) => row.sort((a, b) => LEFT_TO_RIGHT.indexOf(a.sign.side) - LEFT_TO_RIGHT.indexOf(b.sign.side)));
}

function poseOf({ sign, dirX, dirZ, away, height }: Sized, viewer: Viewer, aside: number, bottom: number): SignPose {
  const reach = Math.min(away, drawnAtM);
  return {
    x: viewer.x + (dirX - dirZ * aside) * reach,
    y: viewer.y + (bottom + height / 2) * reach,
    z: viewer.z + (dirZ + dirX * aside) * reach,
    width: height * sign.aspect * reach,
    height: height * reach,
  };
}
