import type { Point } from "../../../geo/projection";
import type { WheelSpec } from "../car-shape/body-spec";

export const WHEELS = [
  { side: 1, isFront: true },
  { side: -1, isFront: true },
  { side: 1, isFront: false },
  { side: -1, isFront: false },
] as const;

export function wheelPlace({ trackX, frontZ, rearZ }: WheelSpec, index: number): Point {
  const { side, isFront } = WHEELS[index];
  return { x: side * trackX, z: isFront ? frontZ : rearZ };
}
