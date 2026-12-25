import { ShapeUtils, Vector2 } from "three";
import { boxOf, isInsidePolygon } from "../../geo/polygon";
import { distance } from "../../geo/polyline";
import type { Point } from "../../geo/projection";
import { rangeOf } from "../../geo/random";
import type { BuildingPlan } from "./building-plan";
import { linear, look, mix, type Rgb } from "./look";
import { photoLayer } from "./surface/photo-files";
import { addMansard } from "./mansard-roof";
import type { MeshBuilder, Surface } from "./mesh-builder";
import { addPitchedRoof } from "./pitched-roof";

const { buildings: style } = look;
const PLASTER: Surface = { photo: photoLayer("stucco") };
const FLAT_ROOF: Surface = { photo: photoLayer(style.flatRoof) };
const PARAPET_SHADE = 0.78;
const UNDERSIDE_SHADE = 0.45;
const MAX_MITRE = 2;
const TRIM = linear(style.trim);
const BOX_TRIES = 6;

export class RoofMesher {
  addRoof(mesh: MeshBuilder, plan: BuildingPlan, sides: readonly (readonly boolean[])[]): void {
    const { building, rings, eavesY } = plan;
    if (plan.isRaised) this.#addSurface(mesh, rings, building.baseY, false, plan.roofTint);
    if (plan.roofParts.length > 0) {
      this.#addSurface(mesh, rings, eavesY, true, plan.roofTint);
      addPitchedRoof(mesh, plan);
      return;
    }
    if (plan.insetM > 0) {
      this.#addSurface(mesh, addMansard(mesh, plan, sides), building.topY, true, plan.roofTint);
      return;
    }
    const roofY = building.topY - style.parapetM;
    this.#addSurface(mesh, rings, roofY, true, plan.roofTint);
    for (const ring of rings) this.#addParapet(mesh, ring, roofY, building.topY, plan);
    if (plan.footprint > style.rooftop.minFootprintM2 && plan.random() < style.rooftop.share) this.#addRooftopBox(mesh, plan, roofY);
  }

  #addSurface(mesh: MeshBuilder, rings: readonly Point[][], y: number, isTop: boolean, tint: Rgb): void {
    const points = rings.flat();
    const [contour, ...holes] = rings.map((ring) => ring.map(({ x, z }) => new Vector2(x, z)));
    mesh.covered(FLAT_ROOF).tinted(tint).shaded(isTop ? 1 : UNDERSIDE_SHADE).facing(0, isTop ? 1 : -1, 0);
    const vertices = points.map(({ x, z }) => mesh.vertex(x, y, z));
    for (const [a, b, c] of ShapeUtils.triangulateShape(contour, holes)) {
      const isUp = facesUp(points[a], points[b], points[c]);
      if (isUp === isTop) mesh.triangle(vertices[a], vertices[b], vertices[c]);
      else mesh.triangle(vertices[a], vertices[c], vertices[b]);
    }
  }

  #addParapet(mesh: MeshBuilder, ring: readonly Point[], roofY: number, topY: number, plan: BuildingPlan): void {
    const inner = inset(ring, style.parapetInsetM);
    ring.forEach((a, i) => {
      const j = (i + 1) % ring.length;
      const [b, c, d] = [ring[j], inner[j], inner[i]];
      mesh.covered(PLASTER).tinted(TRIM).shaded(1).facing(0, 1, 0);
      mesh.quad(mesh.vertex(d.x, topY, d.z), mesh.vertex(c.x, topY, c.z), mesh.vertex(b.x, topY, b.z), mesh.vertex(a.x, topY, a.z));
      const length = distance(d, c) || 1;
      mesh.tinted(mix(plan.tint, TRIM, 0.5)).shaded(PARAPET_SHADE).facing(-(c.z - d.z) / length, 0, (c.x - d.x) / length);
      mesh.quad(mesh.vertex(d.x, roofY, d.z), mesh.vertex(c.x, roofY, c.z), mesh.vertex(c.x, topY, c.z), mesh.vertex(d.x, topY, d.z));
    });
  }

  #addRooftopBox(mesh: MeshBuilder, plan: BuildingPlan, roofY: number): void {
    const { random, rings } = plan;
    const [ring, ...holes] = rings;
    const box = boxOf(ring);
    const { sizeM, heightM } = style.rooftop;
    const length = distance(ring[0], ring[1]) || 1;
    const alongX = (ring[1].x - ring[0].x) / length;
    const alongZ = (ring[1].z - ring[0].z) / length;
    for (let i = 0; i < BOX_TRIES; i++) {
      const x = rangeOf([box.minX, box.maxX], random);
      const z = rangeOf([box.minZ, box.maxZ], random);
      const [halfLong, halfWide] = [rangeOf(sizeM, random) / 2, rangeOf(sizeM, random) / 2];
      const corner = (along: number, out: number) => ({
        x: x + alongX * halfLong * along + alongZ * halfWide * out,
        z: z + alongZ * halfLong * along - alongX * halfWide * out,
      });
      const corners = [corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)];
      if (!corners.every((point) => isInsidePolygon(point, { ring, holes }))) continue;
      this.#addBlock(mesh, corners, roofY, roofY + style.parapetM + rangeOf(heightM, random));
      return;
    }
  }

  #addBlock(mesh: MeshBuilder, ring: readonly Point[], bottom: number, top: number): void {
    const tint = linear(style.roofTints[2]);
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const length = distance(a, b) || 1;
      mesh.covered(PLASTER).tinted(tint).shaded(1).facing((b.z - a.z) / length, 0, -(b.x - a.x) / length);
      mesh.quad(mesh.vertex(b.x, bottom, b.z), mesh.vertex(a.x, bottom, a.z), mesh.vertex(a.x, top, a.z), mesh.vertex(b.x, top, b.z));
    });
    this.#addSurface(mesh, [[...ring]], top, true, tint);
  }
}

function facesUp(a: Point, b: Point, c: Point): boolean {
  return (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z) > 0;
}

function inset(ring: readonly Point[], depth: number): Point[] {
  return ring.map((point, i) => {
    const before = ring[(i + ring.length - 1) % ring.length];
    const after = ring[(i + 1) % ring.length];
    const inLength = distance(before, point) || 1;
    const outLength = distance(point, after) || 1;
    const first = { x: -(point.z - before.z) / inLength, z: (point.x - before.x) / inLength };
    const second = { x: -(after.z - point.z) / outLength, z: (after.x - point.x) / outLength };
    const scale = depth / Math.max(1 / MAX_MITRE, 1 + first.x * second.x + first.z * second.z);
    return { x: point.x + (first.x + second.x) * scale, z: point.z + (first.z + second.z) * scale };
  });
}
