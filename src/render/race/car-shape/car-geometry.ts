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
  const geometry = assemble([hullFacets, cabinFacets, partShell.toFacets(), ...decals]);
  return withCabin(geometry, spec.cabin);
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
  const details = new Float32Array(vertexCount * 4);
  let vertex = 0;
  for (const piece of pieces) {
    positions.set(piece.positions, vertex * 3);
    normals.set(piece.normals, vertex * 3);
    if (piece.details) details.set(piece.details, vertex * 4);
    piece.surfaces.forEach((name, face) => {
      const surface = surfaceFor(name);
      const finish = finishOf(surface);
      for (let corner = 0; corner < 3; corner++) {
        const at = vertex + face * 3 + corner;
        surface.color.toArray(colors, at * 3);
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
  geometry.setAttribute("detail", new THREE.BufferAttribute(details, 4));
  return mergeVertices(geometry);
}

function withCabin(geometry: THREE.BufferGeometry, cabin: BodySpec["cabin"]): THREE.BufferGeometry {
  const middle = cabin[Math.floor(cabin.length / 2)];
  const roof = Math.max(...cabin.map((row) => row[row.length - 1]));
  const extent = [middle[2], roof, cabin[0][0], cabin[cabin.length - 1][0]];
  const count = geometry.getAttribute("position").count;
  const cabins = new Float32Array(count * 4);
  for (let vertex = 0; vertex < count; vertex++) cabins.set(extent, vertex * 4);
  return geometry.setAttribute("cabin", new THREE.BufferAttribute(cabins, 4));
}
