import * as THREE from "three";
import bodies from "../../../../config/car-bodies.json";
import { float } from "../../shader-text";

export type SurfaceName = keyof typeof bodies.surfaces;
export type Pattern = "none" | "head" | "tail" | "plate" | "grille" | "glass" | "tyre" | "glow" | "badge" | "beacon";
export type Surface = { color: THREE.Color; isPainted: boolean; roughness: number; metalness: number; pattern: Pattern };

type SurfaceSpec = { color: string; roughness: number; metalness: number; isPainted?: boolean; pattern?: string };

const PATTERN_CODES: Record<Pattern, number> = { none: 0, head: 1, tail: 2, plate: 3, grille: 4, glass: 5, tyre: 6, glow: 7, badge: 8, beacon: 9 };

const surfaces = new Map<SurfaceName, Surface>(
  Object.entries(bodies.surfaces as Record<string, SurfaceSpec>).map(([name, spec]) => [
    name as SurfaceName,
    {
      color: new THREE.Color(spec.color),
      isPainted: spec.isPainted ?? false,
      roughness: spec.roughness,
      metalness: spec.metalness,
      pattern: (spec.pattern ?? "none") as Pattern,
    },
  ]),
);

export function surfaceFor(name: SurfaceName): Surface {
  const surface = surfaces.get(name);
  if (!surface) throw new Error(`There is no surface called "${name}" in config/car-bodies.json.`);
  return surface;
}

export function finishOf({ isPainted, roughness, metalness, pattern }: Surface): [number, number, number, number] {
  return [isPainted ? 1 : 0, roughness, metalness, PATTERN_CODES[pattern]];
}

export function hasPattern(finish: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, corner: number, pattern: Pattern): boolean {
  return finish.getW(corner) === PATTERN_CODES[pattern];
}

export function isPattern(pattern: Pattern): string {
  return `isPattern( ${float(PATTERN_CODES[pattern], 1)} )`;
}
