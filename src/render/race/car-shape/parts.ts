import type { LoftProfile, WheelArches } from "./loft";
import type { Shell, Vec3 } from "./shell";
import type { SurfaceName } from "./surfaces";

export type BoxSpec = {
  surface: string;
  at: number[];
  size: number[];
  topScale?: number[];
  tilt?: number;
  mirror?: boolean;
};
export type TubeSpec = { surface: string; from: number[]; to: number[]; radius: number; mirror?: boolean };

const TUBE_SIDES = 10;
const LIP_SLICES = 16;
const LIP_WIDTH_M = 0.075;
const LIP_TUCK_M = 0.03;
const LIP_SINK_M = 0.01;

export function addBox(shell: Shell, { surface, at, size, topScale = [1, 1], tilt = 0, mirror }: BoxSpec): void {
  const [width, height, depth] = size;
  const cornerAt = (side: number, up: number, back: number): Vec3 => {
    const scale = up > 0 ? topScale : [1, 1];
    const x = (side * width * scale[0]) / 2;
    const y = (up * height) / 2;
    const z = (back * depth * scale[1]) / 2;
    return [at[0] + x, at[1] + y * Math.cos(tilt) - z * Math.sin(tilt), at[2] + y * Math.sin(tilt) + z * Math.cos(tilt)];
  };
  const faces = [
    [cornerAt(1, -1, -1), cornerAt(1, 1, -1), cornerAt(1, 1, 1), cornerAt(1, -1, 1)],
    [cornerAt(-1, -1, 1), cornerAt(-1, 1, 1), cornerAt(-1, 1, -1), cornerAt(-1, -1, -1)],
    [cornerAt(-1, 1, -1), cornerAt(-1, 1, 1), cornerAt(1, 1, 1), cornerAt(1, 1, -1)],
    [cornerAt(-1, -1, 1), cornerAt(-1, -1, -1), cornerAt(1, -1, -1), cornerAt(1, -1, 1)],
    [cornerAt(-1, -1, -1), cornerAt(-1, 1, -1), cornerAt(1, 1, -1), cornerAt(1, -1, -1)],
    [cornerAt(1, -1, 1), cornerAt(1, 1, 1), cornerAt(-1, 1, 1), cornerAt(-1, -1, 1)],
  ];
  for (const [a, b, c, d] of faces) placeQuad(shell, [a, b, c, d], surface as SurfaceName, mirror);
}

export function addTube(shell: Shell, { surface, from, to, radius, mirror }: TubeSpec): void {
  const axis = normalize([to[0] - from[0], to[1] - from[1], to[2] - from[2]]);
  const side = normalize(cross(axis, Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
  const up = cross(side, axis);
  const ringPoint = (center: number[], i: number): Vec3 => {
    const angle = (i / TUBE_SIDES) * Math.PI * 2;
    const a = Math.cos(angle) * radius;
    const b = Math.sin(angle) * radius;
    return [center[0] + side[0] * a + up[0] * b, center[1] + side[1] * a + up[1] * b, center[2] + side[2] * a + up[2] * b];
  };
  const start: Vec3 = [from[0], from[1], from[2]];
  const end: Vec3 = [to[0], to[1], to[2]];
  for (let i = 0; i < TUBE_SIDES; i++) {
    const near = [ringPoint(from, i), ringPoint(from, i + 1)];
    const far = [ringPoint(to, i), ringPoint(to, i + 1)];
    placeQuad(shell, [near[0], far[0], far[1], near[1]], surface as SurfaceName, mirror);
    placeQuad(shell, [start, near[0], near[1], start], surface as SurfaceName, mirror);
    placeQuad(shell, [end, far[1], far[0], end], surface as SurfaceName, mirror);
  }
}

export function addArchLips(shell: Shell, hull: LoftProfile, arches: WheelArches, flare: number, surface: SurfaceName): void {
  for (const center of arches.centers) {
    const rings = Array.from({ length: LIP_SLICES + 1 }, (_, i) => lipRing(hull, arches, center, (i / LIP_SLICES) * Math.PI, flare));
    for (let i = 0; i < LIP_SLICES; i++) {
      for (let row = 0; row < rings[i].length - 1; row++) {
        shell.quadOnBothSides(rings[i][row], rings[i][row + 1], rings[i + 1][row + 1], rings[i + 1][row], surface);
      }
    }
  }
}

function lipRing(hull: LoftProfile, arches: WheelArches, center: number, angle: number, flare: number): Vec3[] {
  const pointAt = (radius: number, outwards: number): Vec3 => {
    const z = center - Math.cos(angle) * radius;
    const { x, y, outX, outY } = hull.sidePointAt(z, arches.height + Math.sin(angle) * radius);
    return [x + outX * outwards, y + outY * outwards, z];
  };
  const { radius } = arches;
  const inner = pointAt(radius, 0);
  return [
    [inner[0] - LIP_TUCK_M * 3, inner[1], inner[2]],
    pointAt(radius - 0.005, flare),
    pointAt(radius + LIP_WIDTH_M * 0.4, flare),
    pointAt(radius + LIP_WIDTH_M, -LIP_SINK_M),
  ];
}

function placeQuad(shell: Shell, [a, b, c, d]: Vec3[], surface: SurfaceName, mirror = false): void {
  if (mirror) shell.quadOnBothSides(a, b, c, d, surface);
  else shell.quad(a, b, c, d, surface);
}

function cross(a: readonly number[], b: readonly number[]): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize([x, y, z]: readonly number[]): Vec3 {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}
