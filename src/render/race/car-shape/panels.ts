import { clamp } from "../easing";
import { clipByEdge, type Corner } from "./clip";
import type { Facets } from "./shell";
import type { SurfaceName } from "./surfaces";

export const PANEL_NAMES = ["bonnet", "rightDoor", "leftDoor", "frontBumper", "rearBumper", "bootLid", "roofSign"] as const;
export type PanelName = (typeof PANEL_NAMES)[number];
export type PanelZone = {
  panel: string;
  on: string;
  x?: number[];
  y?: number[];
  z?: number[];
  inward: number[];
  narrow?: number;
  mirror?: boolean;
  isLining?: boolean;
};

type Zone = { bit: number; low: number[]; high: number[]; inward: number[]; narrow: number; isLining: boolean };

const EVERYWHERE = [-9, 9];
const RIM_M = 0.03;
const SAME_PLACE_M = 1e-5;
const MIRRORED: Partial<Record<PanelName, PanelName>> = { rightDoor: "leftDoor" };
const HIDING_PLACE = [0, 0.45, 0];

export function bitOf(name: string): number {
  const index = PANEL_NAMES.indexOf(name as PanelName);
  if (index < 0) throw new Error(`There is no car panel called "${name}".`);
  return 2 ** index;
}

export function hasPanel(mask: number, name: PanelName): boolean {
  return (mask & bitOf(name)) !== 0;
}

export function cutPanels(base: Facets, specs: readonly PanelZone[], on: string): Facets {
  const zones = specs.filter((spec) => spec.on === on).flatMap(zonesOf);
  const positions: number[] = [];
  const normals: number[] = [];
  const surfaces: SurfaceName[] = [];
  const panels: number[] = [];
  const recesses: number[] = [];
  base.surfaces.forEach((surface, face) => {
    const corners = cornersOf(base, face);
    const near = surface === "paint" ? zones.filter((zone) => touches(zone, corners)) : [];
    for (const piece of near.reduce(splitAlong, [corners])) {
      const zone = near.find((candidate) => holds(candidate, middleOf(piece)));
      for (let i = 2; i < piece.length; i++) {
        surfaces.push(zone?.isLining ? "well" : surface);
        panels.push(zone?.bit ?? 0);
        for (const corner of [piece[0], piece[i - 1], piece[i]]) {
          positions.push(corner[0], corner[1], corner[2]);
          normals.push(corner[3], corner[4], corner[5]);
          recesses.push(...(zone ? recessAt(zone, corner) : [0, 0, 0]));
        }
      }
    }
  });
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    surfaces,
    panels: new Uint8Array(panels),
    recesses: new Float32Array(recesses),
  };
}

export function hideWithPanel(facets: Facets, panels: Uint8Array): Facets {
  const recesses = new Float32Array(facets.positions.length);
  for (let i = 0; i < recesses.length; i++) {
    if (panels[Math.floor(i / 9)] > 0) recesses[i] = HIDING_PLACE[i % 3] - facets.positions[i];
  }
  return { ...facets, panels, recesses };
}

export function facesOfPanel(facets: Facets, bit: number): Facets | undefined {
  const { positions, normals, surfaces, details, panels } = facets;
  const faces = surfaces.flatMap((surface, face) => (panels?.[face] === bit && surface !== "well" ? [face] : []));
  if (faces.length === 0) return undefined;
  const pick = (source: Float32Array, size: number) => new Float32Array(faces.flatMap((face) => [...source.subarray(face * size, (face + 1) * size)]));
  return {
    positions: pick(positions, 9),
    normals: pick(normals, 9),
    surfaces: faces.map((face) => surfaces[face]),
    details: details && pick(details, 12),
  };
}

export function backOf({ positions, normals, surfaces }: Facets, thickness: number): Facets {
  const back = { positions: new Float32Array(positions.length), normals: new Float32Array(normals.length) };
  for (let vertex = 0; vertex < positions.length / 3; vertex++) {
    const from = (vertex + [0, 1, -1][vertex % 3]) * 3;
    for (let axis = 0; axis < 3; axis++) {
      back.positions[vertex * 3 + axis] = positions[from + axis] - normals[from + axis] * thickness;
      back.normals[vertex * 3 + axis] = -normals[from + axis];
    }
  }
  return { ...back, surfaces: surfaces.map(() => "trim") };
}

function zonesOf(spec: PanelZone): Zone[] {
  const { panel, x = EVERYWHERE, y = EVERYWHERE, z = EVERYWHERE, inward, narrow = 0, mirror, isLining = false } = spec;
  const zone = { bit: bitOf(panel), low: [x[0], y[0], z[0]], high: [x[1], y[1], z[1]], inward, narrow, isLining };
  if (!mirror) return [zone];
  const partner = MIRRORED[panel as PanelName] ?? panel;
  return [
    zone,
    { ...zone, bit: bitOf(partner), low: [-x[1], y[0], z[0]], high: [-x[0], y[1], z[1]], inward: [-inward[0], inward[1], inward[2]] },
  ];
}

function cornersOf({ positions, normals }: Facets, face: number): Corner[] {
  return [0, 3, 6].map((offset) => {
    const at = face * 9 + offset;
    return [...positions.subarray(at, at + 3), ...normals.subarray(at, at + 3)];
  });
}

function touches({ low, high }: Zone, corners: readonly Corner[]): boolean {
  return low.every((limit, axis) => {
    const values = corners.map((corner) => corner[axis]);
    return Math.max(...values) > limit + SAME_PLACE_M && Math.min(...values) < high[axis] - SAME_PLACE_M;
  });
}

function splitAlong(pieces: Corner[][], { low, high }: Zone): Corner[][] {
  let result = pieces;
  for (let axis = 0; axis < 3; axis++) {
    for (const limit of [low[axis], low[axis] + RIM_M, high[axis] - RIM_M, high[axis]]) {
      result = result.flatMap((piece) => splitAt(piece, axis, limit));
    }
  }
  return result;
}

function splitAt(piece: Corner[], axis: number, limit: number): Corner[][] {
  const isBelow = piece.every((corner) => corner[axis] <= limit + SAME_PLACE_M);
  const isAbove = piece.every((corner) => corner[axis] >= limit - SAME_PLACE_M);
  if (isBelow || isAbove) return [piece];
  const below = clipByEdge(piece, (corner) => limit - corner[axis]);
  const above = clipByEdge(piece, (corner) => corner[axis] - limit);
  return [below, above].filter(({ length }) => length >= 3);
}

function middleOf(piece: readonly Corner[]): number[] {
  return [0, 1, 2].map((axis) => piece.reduce((total, corner) => total + corner[axis], 0) / piece.length);
}

function holds({ low, high }: Zone, point: readonly number[]): boolean {
  return point.every((value, axis) => value > low[axis] && value < high[axis]);
}

function recessAt({ low, high, inward, narrow }: Zone, corner: Corner): number[] {
  const toRim = Math.min(...low.map((limit, axis) => Math.min(corner[axis] - limit, high[axis] - corner[axis])));
  const share = clamp(toRim / RIM_M, 0, 1);
  return [(inward[0] - corner[0] * narrow) * share, inward[1] * share, inward[2] * share];
}
