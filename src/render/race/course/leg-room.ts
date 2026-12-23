import look from "../../../../config/race-look.json";
import type { Gate } from "../../../course/types";
import { segmentsCross } from "../../../geo/polyline";
import type { City } from "../../../world/city";

const { kerbGap, thickness, leastShare } = look.gantry;

export function legSpread(gate: Pick<Gate, "x" | "z" | "dirX" | "dirZ" | "halfWidth">, walls: City["walls"]): number {
  const wanted = gate.halfWidth + kerbGap;
  const outer = wanted + thickness / 2;
  let room = outer;
  for (const side of [1, -1]) {
    const foot = { x: gate.x - gate.dirZ * outer * side, z: gate.z + gate.dirX * outer * side };
    walls.forEachNear(gate.x, gate.z, outer, ({ a, b, kind }) => {
      if (kind === "building") room = Math.min(room, (segmentsCross(gate, foot, a, b) ?? 1) * outer);
    });
  }
  return Math.max(gate.halfWidth * leastShare, room - thickness / 2);
}
