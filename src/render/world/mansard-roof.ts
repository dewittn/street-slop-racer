import { distance } from "../../geo/polyline";
import type { Point } from "../../geo/projection";
import type { BuildingPlan } from "./building-plan";
import { look } from "./look";
import type { MeshBuilder } from "./mesh-builder";
import { addFace, normalOf, type Corner } from "./pitched-roof";
import { photoLayer } from "./surface/photo-files";
import { windowPattern } from "./surface/surface-material";

const LEAST_TURN = 0.2;
const MOST_REACH = 2.5;

export function addMansard(mesh: MeshBuilder, plan: BuildingPlan, sides: readonly (readonly boolean[])[]): Point[][] {
  return plan.rings.map((ring, i) => addSkirt(mesh, plan, ring, sides[i] ?? []));
}

function addSkirt(mesh: MeshBuilder, plan: BuildingPlan, ring: readonly Point[], isParty: readonly boolean[]): Point[] {
  const { eavesY, building, insetM } = plan;
  const inner = insetBy(ring, ring.map((_, i) => (isParty[i] ? 0 : insetM)));
  ring.forEach((a, i) => {
    const j = (i + 1) % ring.length;
    const [b, c, d] = [ring[j], inner[j], inner[i]];
    const corners: Corner[] = [[b.x, eavesY, b.z], [a.x, eavesY, a.z], [d.x, building.topY, d.z], [c.x, building.topY, c.z]];
    const length = distance(a, b);
    if (length < 0.01) return;
    if (isParty[i]) {
      mesh.covered(plan.wall).tinted(plan.tint).shaded(1);
      addFace(mesh, corners, [(b.z - a.z) / length, 0, -(b.x - a.x) / length]);
      return;
    }
    const bays = Math.round(length / look.buildings.bayWidthM);
    const pattern = bays > 0 ? windowPattern("dormer") : 0;
    mesh.covered({ photo: photoLayer(plan.roof), pattern, seed: plan.seed }).tinted(plan.roofTint).shaded(1);
    addFace(mesh, corners, normalOf(corners), [[0, 0], [bays, 0], [bays, 1], [0, 1]]);
  });
  return inner;
}

export function insetBy(ring: readonly Point[], depths: readonly number[]): Point[] {
  return ring.map((point, i) => {
    const last = (i + ring.length - 1) % ring.length;
    const [before, after] = [inwardOf(ring[last], point), inwardOf(point, ring[(i + 1) % ring.length])];
    const [first, second] = [depths[last], depths[i]];
    const turn = before.x * after.z - before.z * after.x;
    if (Math.abs(turn) < LEAST_TURN) {
      const depth = Math.max(first, second);
      return { x: point.x + after.x * depth, z: point.z + after.z * depth };
    }
    const x = (first * after.z - second * before.z) / turn;
    const z = (second * before.x - first * after.x) / turn;
    const scale = Math.min(1, (Math.max(first, second) * MOST_REACH) / (Math.hypot(x, z) || 1));
    return { x: point.x + x * scale, z: point.z + z * scale };
  });
}

function inwardOf(a: Point, b: Point): Point {
  const length = distance(a, b) || 1;
  return { x: -(b.z - a.z) / length, z: (b.x - a.x) / length };
}
