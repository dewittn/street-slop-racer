import { Color } from "three";
import settings from "../../../config/world-look.json";

export type Rgb = readonly [number, number, number];

export const look = settings;

const known = new Map<string, Rgb>();
const scratch = new Color();

export function linear(hex: string): Rgb {
  const cached = known.get(hex);
  if (cached) return cached;
  scratch.set(hex);
  const colour: Rgb = [scratch.r, scratch.g, scratch.b];
  known.set(hex, colour);
  return colour;
}

export function enliven([r, g, b]: Rgb, amount: number): Rgb {
  const grey = r * 0.2126 + g * 0.7152 + b * 0.0722;
  const saturation = (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(r, g, b, 0.001);
  const boost = 1 + (amount - 1) * Math.max(0, 1 - saturation * 2);
  const push = (channel: number) => Math.min(1, Math.max(0, grey + (channel - grey) * boost));
  return [push(r), push(g), push(b)];
}

export function shade([r, g, b]: Rgb, amount: number): Rgb {
  return [r * amount, g * amount, b * amount];
}

export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
