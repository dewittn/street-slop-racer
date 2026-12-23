import * as THREE from "three";
import bodies from "../../../../config/car-bodies.json";
import type { BodySpec } from "./body-spec";
import { assemble, bowEnds, withCabin } from "./car-geometry";
import { applyDecals } from "./decals";
import { buildLoft, LoftProfile } from "./loft";
import { addBox } from "./parts";
import { Shell, type Facets, type Vec3 } from "./shell";
import type { SurfaceName } from "./surfaces";

const { surfaces: shownSurfaces, wheelSides, rimShare, wheelStandOutM } = bodies.far;
const WHOLE_BODY_M = 9;

export function buildFarCar(spec: BodySpec): THREE.BufferGeometry {
  const profile = new LoftProfile(spec.hull);
  const hullShell = new Shell();
  buildLoft(hullShell, profile, "paint", { step: WHOLE_BODY_M, isPlain: true });
  hullShell.reshape(bowEnds(spec, profile));
  const cabinShell = new Shell();
  buildLoft(cabinShell, new LoftProfile(spec.cabin), "paint", { step: WHOLE_BODY_M, isPlain: true });
  const [hull, cabin] = [hullShell.toFacets(), cabinShell.toFacets()];
  const decals = spec.decals.filter(({ surface }) => shownSurfaces.includes(surface)).map((decal) => ({ ...decal, round: 0 }));
  const pieces: Facets[] = [hull, cabin, applyDecals(decals, "hull", hull), applyDecals(decals, "cabin", cabin), buildFittings(spec, profile)];
  return withCabin(assemble(pieces), spec.cabin);
}

function buildFittings(spec: BodySpec, hull: LoftProfile): Facets {
  const shell = new Shell();
  const { radius, width, frontZ, rearZ } = spec.wheel;
  for (const z of [frontZ, rearZ]) {
    const outer = Math.max(...hull.cornersAt(z).map(({ x }) => x)) + wheelStandOutM;
    addWheel(shell, { z, radius, outer, inner: outer - width });
  }
  for (const box of spec.boxes) if (box.panel === "roofSign") addBox(shell, box);
  return shell.toFacets();
}

type FarWheel = { z: number; radius: number; outer: number; inner: number };

function addWheel(shell: Shell, { z, radius, outer, inner }: FarWheel): void {
  const onRim = (x: number, share: number, step: number): Vec3 => {
    const angle = (step / wheelSides) * Math.PI * 2;
    return [x, radius + Math.sin(angle) * radius * share, z - Math.cos(angle) * radius * share];
  };
  const hub: Vec3 = [outer, radius, z];
  const rubber: SurfaceName = "trim";
  for (let i = 0; i < wheelSides; i++) {
    const [from, to] = [i, i + 1];
    shell.quadOnBothSides(onRim(inner, 1, from), onRim(inner, 1, to), onRim(outer, 1, to), onRim(outer, 1, from), rubber);
    shell.quadOnBothSides(onRim(outer, 1, from), onRim(outer, 1, to), onRim(outer, rimShare, to), onRim(outer, rimShare, from), rubber);
    shell.quadOnBothSides(onRim(outer, rimShare, from), onRim(outer, rimShare, to), hub, hub, "gunmetal");
  }
}
