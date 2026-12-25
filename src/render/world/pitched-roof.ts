import type { Point } from "../../geo/projection";
import type { BuildingPlan } from "./building-plan";
import { linear, look } from "./look";
import type { MeshBuilder, Surface } from "./mesh-builder";
import type { RoofPart } from "./roof-parts";
import { photoLayer } from "./surface/photo-files";

export type Corner = readonly [x: number, y: number, z: number];

const { buildings: style } = look;
const PLASTER: Surface = { photo: photoLayer("stucco") };
const TRIM = linear(style.trim);
const UNDERSIDE_SHADE = 0.45;

export function riseOf({ halfWidth }: RoofPart, { riseShare, maxRiseM }: { riseShare: number; maxRiseM: number }): number {
  return Math.min(maxRiseM, halfWidth * 2 * riseShare);
}

export function addPitchedRoof(mesh: MeshBuilder, plan: BuildingPlan): void {
  for (const part of plan.roofParts) addPart(mesh, plan, part);
}

function addPart(mesh: MeshBuilder, plan: BuildingPlan, part: RoofPart): void {
  const { centre, along, halfLength, halfWidth } = part;
  const { overhangM } = style.gable;
  const rise = Math.min(riseOf(part, plan.pitch), plan.building.topY - plan.eavesY);
  const highY = plan.eavesY + rise;
  const lowY = plan.eavesY - (rise * overhangM) / halfWidth;
  const at = (length: number, width: number, y: number): Corner => [
    centre.x + along.x * length - along.z * width,
    y,
    centre.z + along.z * length + along.x * width,
  ];
  const [reach, wide] = [halfLength + overhangM, halfWidth + overhangM];
  const ridge = plan.isHipped ? Math.max(0, reach - wide) : reach;
  for (const side of [1, -1]) {
    addSlope(mesh, plan, [at(-reach * side, wide * side, lowY), at(reach * side, wide * side, lowY), at(ridge * side, 0, highY), at(-ridge * side, 0, highY)]);
    if (plan.isHipped) addSlope(mesh, plan, [at(reach * side, wide * side, lowY), at(reach * side, -wide * side, lowY), at(ridge * side, 0, highY)]);
    else addGableEnd(mesh, plan, along, side, [at(halfLength * side, halfWidth * side, plan.eavesY), at(halfLength * side, -halfWidth * side, plan.eavesY), at(halfLength * side, 0, highY)]);
  }
}

function addGableEnd(mesh: MeshBuilder, plan: BuildingPlan, along: Point, side: number, corners: readonly Corner[]): void {
  mesh.covered(plan.wall).tinted(plan.tint).shaded(1);
  addFace(mesh, corners, [along.x * side, 0, along.z * side]);
}

function addSlope(mesh: MeshBuilder, plan: BuildingPlan, corners: readonly Corner[]): void {
  const [x, y, z] = normalOf(corners);
  const up = Math.sign(y) || 1;
  mesh.covered({ photo: photoLayer(plan.roof) }).tinted(plan.roofTint).shaded(1);
  addFace(mesh, corners, [x * up, y * up, z * up]);
  mesh.covered(PLASTER).tinted(TRIM).shaded(UNDERSIDE_SHADE);
  addFace(mesh, corners, [-x * up, -y * up, -z * up]);
}

export function addFace(mesh: MeshBuilder, corners: readonly Corner[], normal: Corner, uvs?: readonly (readonly [number, number])[]): void {
  mesh.facing(...normal);
  const vertices = corners.map(([x, y, z], i) => mesh.vertex(x, y, z, ...(uvs?.[i] ?? [0, 0])));
  const drawn = normalOf(corners);
  const isForward = drawn[0] * normal[0] + drawn[1] * normal[1] + drawn[2] * normal[2] > 0;
  for (let i = 1; i < vertices.length - 1; i++) {
    if (isForward) mesh.triangle(vertices[0], vertices[i], vertices[i + 1]);
    else mesh.triangle(vertices[0], vertices[i + 1], vertices[i]);
  }
}

export function normalOf([a, b, c]: readonly Corner[]): Corner {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const scale = 1 / (Math.hypot(x, y, z) || 1);
  return [x * scale, y * scale, z * scale];
}
