import settings from "../../../config/bridges.json";
import type { Point } from "../../geo/projection";
import type { Ground } from "../../world/ground";

type Place = Point & { y: number };

const SAMPLES = 6;
const ROOF_ABOVE_M = 1;

export function highestEye(ground: Ground, eye: Point, target: Place, margin: number): { here: number; ahead: number } {
  let ahead = Infinity;
  let here = Infinity;
  for (let i = 0; i < SAMPLES; i++) {
    const share = i / SAMPLES;
    const roof = ground.roofAt(eye.x + (target.x - eye.x) * share, eye.z + (target.z - eye.z) * share, target.y + ROOF_ABOVE_M);
    if (!roof) continue;
    const underside = roof.height - settings.slabM - margin;
    ahead = Math.min(ahead, (underside - target.y * share) / (1 - share));
    if (i === 0) here = underside;
  }
  return { here, ahead };
}
