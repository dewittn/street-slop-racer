import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import type { BodySpec } from "./body-spec";
import { applyDecals } from "./decals";
import { buildLoft, LoftProfile, type WheelArches } from "./loft";
import { addArchLips, addBox, addTube } from "./parts";
import { Shell, type Facets } from "./shell";
import { finishOf, surfaceFor, type SurfaceName } from "./surfaces";

const BOW_REACH_M = 0.55;
const WELL_CLEARANCE_M = 0.06;
const SHADE_LOW_Y = 0.12;
const SHADE_HIGH_Y = 0.62;
const DARKEST_SHADE = 0.5;

export function buildCarGeometry(spec: BodySpec, step: number): THREE.BufferGeometry {
  const hull = new LoftProfile(spec.hull);
  const arches: WheelArches = {
    centers: [spec.wheel.frontZ, spec.wheel.rearZ],
    height: spec.wheel.radius,
    radius: spec.arch.radius,
    wellX: spec.wheel.trackX - spec.wheel.width / 2 - WELL_CLEARANCE_M,
    floorY: spec.floorY,
  };
  const hullShell = new Shell();
  buildLoft(hullShell, hull, "paint", { step, arches });
  hullShell.reshape(bowEnds(spec, hull));

  const cabinShell = new Shell();
  buildLoft(cabinShell, new LoftProfile(spec.cabin), "paint", { step });

  const partShell = new Shell();
  addArchLips(partShell, hull, arches, spec.arch.flare, spec.arch.surface as SurfaceName);
  for (const box of spec.boxes) addBox(partShell, box);
  for (const tube of spec.tubes) addTube(partShell, tube);

  const hullFacets = hullShell.toFacets();
  const cabinFacets = cabinShell.toFacets();
  const decals = [applyDecals(spec.decals, "hull", hullFacets), applyDecals(spec.decals, "cabin", cabinFacets)];
  return assemble([hullFacets, cabinFacets, partShell.toFacets(), ...decals]);
}

function bowEnds({ bow }: BodySpec, hull: LoftProfile): (point: THREE.Vector3) => void {
  return (point) => {
    const spread = Math.min(1, Math.abs(point.x) / 0.9) ** 2.4;
    const atFront = Math.max(0, 1 - (point.z - hull.front) / BOW_REACH_M);
    const atRear = Math.max(0, 1 - (hull.rear - point.z) / BOW_REACH_M);
    point.z += spread * (bow.front * atFront - bow.rear * atRear);
  };
}

export function assemble(pieces: readonly Facets[]): THREE.BufferGeometry {
  const vertexCount = pieces.reduce((total, { surfaces }) => total + surfaces.length * 3, 0);
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const colors = new Float32Array(vertexCount * 3);
  const finishes = new Float32Array(vertexCount * 4);
  let vertex = 0;
  for (const piece of pieces) {
    positions.set(piece.positions, vertex * 3);
    normals.set(piece.normals, vertex * 3);
    piece.surfaces.forEach((name, face) => {
      const surface = surfaceFor(name);
      const finish = finishOf(surface);
      for (let corner = 0; corner < 3; corner++) {
        const at = vertex + face * 3 + corner;
        const shade = surface.isPainted ? shadeAt(positions[at * 3 + 1]) : 1;
        colors.set([surface.color.r * shade, surface.color.g * shade, surface.color.b * shade], at * 3);
        finishes.set(finish, at * 4);
      }
    });
    vertex += piece.surfaces.length * 3;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("finish", new THREE.BufferAttribute(finishes, 4));
  return mergeVertices(geometry);
}

function shadeAt(y: number): number {
  return DARKEST_SHADE + (1 - DARKEST_SHADE) * THREE.MathUtils.smoothstep(y, SHADE_LOW_Y, SHADE_HIGH_Y);
}
