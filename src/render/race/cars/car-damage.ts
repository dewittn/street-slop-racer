import * as THREE from "three";
import look from "../../../../config/race-look.json";
import type { Random } from "../../../geo/random";
import type { Point } from "../../../geo/projection";
import { bitOf, hasPanel, type PanelName } from "../car-shape/panels";
import type { WheelSpec } from "../car-shape/body-spec";
import { clamp } from "../easing";
import { WHEELS, wheelPlace } from "./wheels";

export type Outline = { halfWidth: number; front: number; rear: number };
export type Blow = { at: Point; push: Point; severity: number; isWreck: boolean; wear?: number };
export type Losses = { panels: PanelName[]; wheels: number[] };
type Places = ReadonlyMap<PanelName, { center: { x: number; z: number } }>;

const { damage: tuning } = look;

export class CarDamage {
  readonly dent = new THREE.Vector4(0, 0, 0, 0);
  gone = 0;
  glass = 0;
  wheelsGone = 0;
  sagPitch = 0;
  sagLean = 0;
  wear = 0;
  isTotal = false;
  version = 0;

  get isWhole(): boolean {
    return this.gone === 0 && this.wheelsGone === 0 && this.dent.w === 0 && this.glass === 0;
  }

  hasWheel(index: number): boolean {
    return (this.wheelsGone & (1 << index)) === 0;
  }

  dentBy(blow: Blow, outline: Outline): void {
    const { deepest, shallowest } = tuning.dent;
    const force = blow.isWreck ? 1 : (blow.wear ?? blow.severity);
    const depth = shallowest + (deepest - shallowest) * force;
    this.glass = Math.max(this.glass, force);
    this.wear = Math.max(this.wear, blow.wear ?? 0);
    this.isTotal ||= blow.isWreck;
    if (depth <= this.dent.w) return;
    const { x, z } = onOutline(blow, outline);
    this.dent.set(x, z, Math.atan2(blow.push.x, -blow.push.z), depth);
  }

  lose({ panels, wheels }: Losses): void {
    for (const panel of panels) this.gone |= bitOf(panel);
    for (const wheel of wheels) {
      this.wheelsGone |= 1 << wheel;
      const { side, isFront } = WHEELS[wheel];
      this.sagPitch += isFront ? -tuning.sag : tuning.sag;
      this.sagLean += side * tuning.sag;
    }
  }

  repair(): void {
    if (this.isWhole) return;
    this.dent.set(0, 0, 0, 0);
    this.gone = this.glass = this.wheelsGone = this.sagPitch = this.sagLean = this.wear = 0;
    this.isTotal = false;
    this.version++;
  }
}

export function lossesFor(blow: Blow, damage: CarDamage, places: Places, wheel: WheelSpec, random: Random): Losses {
  const { from, always, chance, wheelFrom, wheelChances } = tuningFor(blow);
  if (blow.severity < from) return { panels: [], wheels: [] };
  const sure = Math.round(always * blow.severity);
  const panels = [...places]
    .filter(([name]) => !hasPanel(damage.gone, name))
    .sort(([, a], [, b]) => gapTo(blow.at, a.center) - gapTo(blow.at, b.center))
    .flatMap(([name], i) => (i < sure || random() < chance ? [name] : []));
  const wheels = [...WHEELS.keys()]
    .filter((index) => damage.hasWheel(index))
    .sort((a, b) => gapTo(blow.at, wheelPlace(wheel, a)) - gapTo(blow.at, wheelPlace(wheel, b)))
    .filter((_, i) => blow.severity >= wheelFrom && random() < (wheelChances[i] ?? 0));
  return { panels, wheels };
}

export function onOutline({ at, push }: Pick<Blow, "at" | "push">, { halfWidth, front, rear }: Outline): Point {
  const x = clamp(at.x, -halfWidth, halfWidth);
  const z = clamp(at.z, front, rear);
  const toSide = push.x === 0 ? Infinity : (push.x > 0 ? x + halfWidth : x - halfWidth) / push.x;
  const toEnd = push.z === 0 ? Infinity : (push.z > 0 ? z - front : z - rear) / push.z;
  const back = Math.min(toSide, toEnd);
  return { x: x - push.x * back, z: z - push.z * back };
}

function tuningFor({ isWreck, wear }: Blow) {
  if (isWreck) return tuning.wreck;
  return wear === undefined ? tuning.hit : tuning.bump;
}

function gapTo(from: Point, { x, z }: Point): number {
  return Math.hypot(from.x - x, from.z - z);
}
