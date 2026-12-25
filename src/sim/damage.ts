import tuning from "../../config/damage.json";
import type { PropKind } from "../world/city";

const { curve, props } = tuning;

export function damageFromHit(speed: number, what: "car" | "wall"): number {
  const { harmlessBelow, breaksAt } = tuning[what];
  const share = (speed - harmlessBelow) / (breaksAt - harmlessBelow);
  return share <= 0 ? 0 : Math.min(1, share ** curve);
}

export function damageFromProp(speed: number, kind: PropKind): number {
  return props[kind] * Math.min(1, speed / props.fullSpeed);
}
