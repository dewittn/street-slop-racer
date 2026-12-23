import settings from "../../../config/city-lights.json";
import { createRandom } from "../../geo/random";
import type { Prop } from "../../world/city";
import type { LampSpot } from "../lights/lamp-grid";
import { look } from "./look";

const { lamp } = look.props;
const HEAD_DROP_M = 0.12;
const COLUMN_STRIDE = 7919;
const ROW_STRIDE = 104729;
const POWER_SPREAD = 0.3;

export const LAMP_HEAD = [lamp.reachM, lamp.heightM - HEAD_DROP_M, 0] as const;

export function lampSpotOf({ id, x, y, z, heading }: Prop): LampSpot {
  const [reach, height] = LAMP_HEAD;
  return {
    x: x + reach * Math.cos(heading),
    y: y + height,
    z: z + reach * Math.sin(heading),
    tone: toneAt(x, z),
    power: 1 - POWER_SPREAD * createRandom(id * COLUMN_STRIDE)(),
  };
}

function toneAt(x: number, z: number): number {
  const { toneBlockM } = settings.lampGrid;
  const block = Math.floor(x / toneBlockM) * COLUMN_STRIDE + Math.floor(z / toneBlockM) * ROW_STRIDE;
  let draw = createRandom(look.seed + block)();
  const shares = settings.lampToneShares;
  for (let tone = 0; tone < shares.length - 1; tone++) {
    draw -= shares[tone];
    if (draw < 0) return tone;
  }
  return shares.length - 1;
}
