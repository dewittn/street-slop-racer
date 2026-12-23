import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import type { BodySpec } from "./body-spec";
import { applyDecals } from "./decals";
import { buildLoft, LoftProfile, type WheelArches } from "./loft";
import { backOf, bitOf, cutPanels, facesOfPanel, hideWithPanel, PANEL_NAMES, type PanelName } from "./panels";
import { addArchLips, addBox, addTube } from "./parts";
import { Shell, type Facets } from "./shell";
import { finishOf, surfaceFor, type SurfaceName } from "./surfaces";

const BOW_REACH_M = 0.55;
const WELL_CLEARANCE_M = 0.06;
const PANEL_THICKNESS_M = 0.02;

export type CarPart = { geometry: THREE.BufferGeometry; center: THREE.Vector3; half: THREE.Vector3 };
export type CarModel = { body: THREE.BufferGeometry; parts: ReadonlyMap<PanelName, CarPart> };

export function buildCarModel(spec: BodySpec, step: number): CarModel {
  const { hull, cabin, fittings } = buildShells(spec, step);
  const decals = [applyDecals(spec.decals, "hull", hull), applyDecals(spec.decals, "cabin", cabin)];
  const extras = [...fittings, ...decals];
  const parts = new Map<PanelName, CarPart>();
  for (const name of PANEL_NAMES) {
    const part = buildPart(name, [hull, cabin], extras, spec);
    if (part) parts.set(name, part);
  }
  return { body: withCabin(assemble([hull, cabin, ...extras]), spec.cabin), parts };
}

function buildShells(spec: BodySpec, step: number): { hull: Facets; cabin: Facets; fittings: Facets[] } {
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

  const lipShell = new Shell();
  addArchLips(lipShell, hull, arches, spec.arch.flare, spec.arch.surface as SurfaceName);
  return {
    hull: cutPanels(hullShell.toFacets(), spec.panels, "hull"),
    cabin: cutPanels(cabinShell.toFacets(), spec.panels, "cabin"),
    fittings: [lipShell.toFacets(), ...buildFittings(spec)],
  };
}

function buildFittings({ boxes, tubes }: BodySpec): Facets[] {
  const shells = new Map<number, Shell>();
  const shellFor = (panel?: string): Shell => {
    const bit = panel ? bitOf(panel) : 0;
    const shell = shells.get(bit) ?? new Shell();
    shells.set(bit, shell);
    return shell;
  };
  for (const box of boxes) addBox(shellFor(box.panel), box);
  for (const tube of tubes) addTube(shellFor(tube.panel), tube);
  return [...shells].map(([bit, shell]) => {
    const facets = shell.toFacets();
    return hideWithPanel(facets, new Uint8Array(facets.surfaces.length).fill(bit));
  });
}

function buildPart(name: PanelName, skins: readonly Facets[], extras: readonly Facets[], spec: BodySpec): CarPart | undefined {
  const bit = bitOf(name);
  const pick = (pieces: readonly Facets[]) => pieces.flatMap((piece) => facesOfPanel(piece, bit) ?? []);
  const skin = pick(skins);
  const pieces = [...skin, ...skin.map((piece) => backOf(piece, PANEL_THICKNESS_M)), ...pick(extras)];
  if (pieces.length === 0) return undefined;
  const geometry = withCabin(assemble(pieces), spec.cabin);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox as THREE.Box3;
  return { geometry, center: box.getCenter(new THREE.Vector3()), half: box.getSize(new THREE.Vector3()).multiplyScalar(0.5) };
}

export function bowEnds({ bow }: BodySpec, hull: LoftProfile): (point: THREE.Vector3) => void {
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
  const panels = new Float32Array(vertexCount * 4);
  let vertex = 0;
  for (const piece of pieces) {
    positions.set(piece.positions, vertex * 3);
    normals.set(piece.normals, vertex * 3);
    if (piece.details) details.set(piece.details, vertex * 4);
    if (piece.panels) writePanels(piece, panels, vertex);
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
  geometry.setAttribute("panel", new THREE.BufferAttribute(panels, 4));
  return mergeVertices(geometry);
}

function writePanels({ panels, recesses, surfaces }: Facets, out: Float32Array, firstVertex: number): void {
  for (let corner = 0; corner < surfaces.length * 3; corner++) {
    const at = (firstVertex + corner) * 4;
    out[at] = panels?.[Math.floor(corner / 3)] ?? 0;
    if (recesses) out.set(recesses.subarray(corner * 3, corner * 3 + 3), at + 1);
  }
}

export function withCabin(geometry: THREE.BufferGeometry, cabin: BodySpec["cabin"]): THREE.BufferGeometry {
  const middle = cabin[Math.floor(cabin.length / 2)];
  const roof = Math.max(...cabin.map((row) => row[row.length - 1]));
  const extent = [middle[2], roof, cabin[0][0], cabin[cabin.length - 1][0]];
  const count = geometry.getAttribute("position").count;
  const cabins = new Float32Array(count * 4);
  for (let vertex = 0; vertex < count; vertex++) cabins.set(extent, vertex * 4);
  return geometry.setAttribute("cabin", new THREE.BufferAttribute(cabins, 4));
}
