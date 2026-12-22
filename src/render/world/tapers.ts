import { Vector3 } from "three";
import { shade, type Rgb } from "./look";
import type { MeshBuilder } from "./mesh-builder";

type Taper = { bottom: number; top: number; lower: number; upper: number; x?: number; z?: number };
export type Limb = { from: Vector3; to: Vector3; lower: number; upper: number };

const POLE_SIDES = 6;

export function addTaper(builder: MeshBuilder, colour: Rgb, { bottom, top, lower, upper, x = 0, z = 0 }: Taper): void {
  const rise = (lower - upper) / (top - bottom);
  const scale = 1 / Math.hypot(1, rise);
  let previous: [number, number] | undefined;
  for (let i = 0; i <= POLE_SIDES; i++) {
    const angle = (i / POLE_SIDES) * Math.PI * 2;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    builder.facing(cos * scale, rise * scale, sin * scale).tinted(colour);
    const low = builder.vertex(x + cos * lower, bottom, z + sin * lower);
    const high = builder.vertex(x + cos * upper, top, z + sin * upper);
    if (previous) builder.quad(low, previous[0], previous[1], high);
    previous = [low, high];
  }
}

export function addLimb(builder: MeshBuilder, colour: Rgb, { from, to, lower, upper }: Limb, sides: number, footShade = 1): void {
  const axis = new Vector3().subVectors(to, from);
  const length = axis.length();
  axis.divideScalar(length || 1);
  const side = new Vector3(Math.abs(axis.y) > 0.9 ? 1 : 0, Math.abs(axis.y) > 0.9 ? 0 : 1, 0).cross(axis).normalize();
  const front = new Vector3().crossVectors(axis, side);
  let previous: [number, number] | undefined;
  for (let i = 0; i <= sides; i++) {
    const angle = (i / sides) * Math.PI * 2;
    const out = new Vector3().addScaledVector(side, Math.cos(angle)).addScaledVector(front, -Math.sin(angle));
    const around = angle * lower;
    builder.facing(out.x, out.y, out.z);
    builder.tinted(shade(colour, footShade));
    const low = builder.vertex(from.x + out.x * lower, from.y + out.y * lower, from.z + out.z * lower, around, from.y);
    builder.tinted(colour);
    const high = builder.vertex(to.x + out.x * upper, to.y + out.y * upper, to.z + out.z * upper, around, from.y + length);
    if (previous) builder.quad(low, previous[0], previous[1], high);
    previous = [low, high];
  }
}
