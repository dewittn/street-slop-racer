import tuning from "../../../../config/street-signs.json";
import type { Point } from "../../../geo/projection";
import type { CrossStreet } from "../../../world/cross-streets";

type Spot = Point & { y: number };
export type Viewer = Spot & { tilt: number; tanHalfFov: number };
export type SignShape = {
  at: Spot;
  side: CrossStreet["side"];
  metres: number;
  aspect: number;
  leastShare: number;
  isLeaving: boolean;
  isCrowdedOut: boolean;
};
export type SignPose = Spot & { width: number; height: number; isCrowdedOut: boolean };

type Sized = { index: number; sign: SignShape; dirX: number; dirZ: number; away: number; height: number };
type Row = { signs: Sized[]; height: number; overRoad: number };

const { drawnAtM, clearanceM, plateM, highest, stackGap, roomToReturn, sideGap } = tuning;
const NEAREST_M = 1;
const LEFT_TO_RIGHT: readonly CrossStreet["side"][] = ["left", "both", "ahead", "right"];

export function stackSigns(signs: readonly SignShape[], viewer: Viewer): SignPose[] {
  const poses: SignPose[] = [];
  const ceiling = viewer.tilt + highest * viewer.tanHalfFov;
  const rows = rowsOf(signs, viewer);
  const crowdedOut = findCrowdedOut(rows, ceiling);
  let shelf = -Infinity;
  for (const row of rows) {
    const isCrowdedOut = crowdedOut.has(row);
    const overRoad = Math.min(row.overRoad, ceiling - row.height);
    const bottom = isCrowdedOut ? overRoad : Math.max(shelf, overRoad);
    if (!isCrowdedOut) shelf = bottom + row.height + stackGap;
    const widths = row.signs.map(({ sign, height }) => height * sign.aspect);
    let left = -(widths.reduce((total, width) => total + width, 0) + sideGap * (widths.length - 1)) / 2;
    row.signs.forEach((sign, i) => {
      poses[sign.index] = { ...poseOf(sign, viewer, left + widths[i] / 2, bottom), isCrowdedOut };
      left += widths[i] + sideGap;
    });
  }
  return poses;
}

function findCrowdedOut(rows: readonly Row[], ceiling: number): Set<Row> {
  const staying = rows.filter(({ signs }) => signs.some(({ sign }) => !sign.isLeaving));
  let stacked = 0;
  for (let i = staying.length - 1; i >= 0; i--) {
    const { signs, height, overRoad } = staying[i];
    stacked += height;
    const spare = signs.some(({ sign }) => sign.isCrowdedOut) ? roomToReturn : 0;
    const isNearest = i === staying.length - 1;
    if (!isNearest && overRoad + stacked + spare > ceiling) return new Set(staying.slice(0, i + 1));
    stacked += stackGap;
  }
  return new Set();
}

function rowsOf(signs: readonly SignShape[], viewer: Viewer): Row[] {
  const rows = new Map<number, Sized[]>();
  signs.forEach((sign, index) => {
    const [awayX, awayZ] = [sign.at.x - viewer.x, sign.at.z - viewer.z];
    const away = Math.max(NEAREST_M, Math.hypot(awayX, awayZ));
    const height = Math.max(plateM / away, sign.leastShare * 2 * viewer.tanHalfFov);
    const row = rows.get(sign.metres) ?? [];
    row.push({ index, sign, dirX: awayX / away, dirZ: awayZ / away, away, height });
    rows.set(sign.metres, row);
  });
  const farthestFirst = [...rows].sort(([a], [b]) => b - a);
  return farthestFirst.map(([, row]) => ({
    signs: row.sort((a, b) => LEFT_TO_RIGHT.indexOf(a.sign.side) - LEFT_TO_RIGHT.indexOf(b.sign.side)),
    height: Math.max(...row.map(({ height }) => height)),
    overRoad: Math.max(...row.map(({ sign, away }) => (sign.at.y + clearanceM - viewer.y) / away)),
  }));
}

function poseOf({ sign, dirX, dirZ, away, height }: Sized, viewer: Viewer, aside: number, bottom: number): Omit<SignPose, "isCrowdedOut"> {
  const reach = Math.min(away, drawnAtM);
  return {
    x: viewer.x + (dirX - dirZ * aside) * reach,
    y: viewer.y + (bottom + height / 2) * reach,
    z: viewer.z + (dirZ + dirX * aside) * reach,
    width: height * sign.aspect * reach,
    height: height * reach,
  };
}
