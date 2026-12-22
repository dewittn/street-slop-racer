import * as THREE from "three";
import bodies from "../../../../config/car-bodies.json";

export type SurfaceName = keyof typeof bodies.surfaces;
export type LightKind = "none" | "head" | "tail";
export type Surface = { color: THREE.Color; isPainted: boolean; roughness: number; metalness: number; light: LightKind };

type SurfaceSpec = { color: string; roughness: number; metalness: number; isPainted?: boolean; light?: string };

const LIGHT_CODES: Record<LightKind, number> = { none: 0, head: 1, tail: 2 };

const surfaces = new Map<SurfaceName, Surface>(
  Object.entries(bodies.surfaces as Record<string, SurfaceSpec>).map(([name, spec]) => [
    name as SurfaceName,
    {
      color: new THREE.Color(spec.color),
      isPainted: spec.isPainted ?? false,
      roughness: spec.roughness,
      metalness: spec.metalness,
      light: (spec.light ?? "none") as LightKind,
    },
  ]),
);

export function surfaceFor(name: SurfaceName): Surface {
  const surface = surfaces.get(name);
  if (!surface) throw new Error(`There is no surface called "${name}" in config/car-bodies.json.`);
  return surface;
}

export function finishOf({ isPainted, roughness, metalness, light }: Surface): [number, number, number, number] {
  return [isPainted ? 1 : 0, roughness, metalness, LIGHT_CODES[light]];
}
