import { ShapeUtils, Vector2 } from "three";
import { boxOf, isInsidePolygon } from "../../geo/polygon";
import { distance } from "../../geo/polyline";
import type { Point } from "../../geo/projection";
import { rangeOf } from "../../geo/random";
import type { BuildingPlan } from "./building-plan";
import { linear, look, mix, type Rgb } from "./look";
import type { MeshBuilder } from "./mesh-builder";
import type { TileSet } from "./tile-set";

const { buildings: style } = look;
const ROOF_TILE_M = 7;
const SHINGLE_TILE_M = 5;
const PARAPET_SHADE = 0.78;
const UNDERSIDE_SHADE = 0.45;
const MAX_MITRE = 2;
const TRIM: Rgb = [0.86, 0.83, 0.77];
const BOX_TRIES = 6;

export class RoofMesher {
  readonly #tiles: TileSet;

  constructor(tiles: TileSet) {
    this.#tiles = tiles;
  }

  addRoof(mesh: MeshBuilder, plan: BuildingPlan): void {
    const { building, rings, eavesY } = plan;
    if (plan.isRaised) this.#addSurface(mesh, rings, building.baseY, false, plan.roofTint);
    if (eavesY < building.topY) {
      this.#addGable(mesh, plan);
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
    mesh.onLayer(this.#tiles.layerOf("roof")).tinted(tint).shaded(isTop ? 1 : UNDERSIDE_SHADE).facing(0, isTop ? 1 : -1, 0);
    const vertices = points.map(({ x, z }) => mesh.vertex(x, y, z, x / ROOF_TILE_M, z / ROOF_TILE_M));
    for (const [a, b, c] of ShapeUtils.triangulateShape(contour, holes)) {
      const isUp = facesUp(points[a], points[b], points[c]);
      if (isUp === isTop) mesh.triangle(vertices[a], vertices[b], vertices[c]);
      else mesh.triangle(vertices[a], vertices[c], vertices[b]);
    }
  }

  #addParapet(mesh: MeshBuilder, ring: readonly Point[], roofY: number, topY: number, plan: BuildingPlan): void {
    const inner = inset(ring, style.parapetInsetM);
    const layer = this.#tiles.layerOf("smooth");
    ring.forEach((a, i) => {
      const j = (i + 1) % ring.length;
      const [b, c, d] = [ring[j], inner[j], inner[i]];
      mesh.onLayer(layer).tinted(TRIM).shaded(1).facing(0, 1, 0);
      mesh.quad(mesh.vertex(d.x, topY, d.z), mesh.vertex(c.x, topY, c.z), mesh.vertex(b.x, topY, b.z), mesh.vertex(a.x, topY, a.z));
      const length = distance(d, c) || 1;
      mesh.tinted(mix(plan.tint, TRIM, 0.5)).shaded(PARAPET_SHADE).facing(-(c.z - d.z) / length, 0, (c.x - d.x) / length);
      mesh.quad(mesh.vertex(d.x, roofY, d.z), mesh.vertex(c.x, roofY, c.z), mesh.vertex(c.x, topY, c.z), mesh.vertex(d.x, topY, d.z));
    });
  }

  #addGable(mesh: MeshBuilder, plan: BuildingPlan): void {
    const { building, eavesY } = plan;
    const [ring] = plan.rings;
    const isLongFirst = distance(ring[0], ring[1]) >= distance(ring[1], ring[2]);
    const [a, b, c, d] = isLongFirst ? ring : [ring[1], ring[2], ring[3], ring[0]];
    const nearRidge = between(d, a, 0.5);
    const farRidge = between(b, c, 0.5);
    this.#addGableEnd(mesh, plan, b, c, farRidge);
    this.#addGableEnd(mesh, plan, d, a, nearRidge);
    const { overhangM } = style.gable;
    const reach = overhangM / (distance(a, d) / 2);
    const stretch = overhangM / (distance(nearRidge, farRidge) || 1);
    const near = between(nearRidge, farRidge, -stretch);
    const far = between(nearRidge, farRidge, 1 + stretch);
    const drop = (building.topY - eavesY) * reach;
    const eave = (corner: Point, ridge: Point, end: Point) => {
      const out = between(ridge, corner, 1 + reach);
      return { x: out.x + end.x - ridge.x, z: out.z + end.z - ridge.z };
    };
    const lowY = eavesY - drop;
    this.#addSlope(mesh, plan, [eave(a, nearRidge, near), eave(b, farRidge, far), far, near], lowY);
    this.#addSlope(mesh, plan, [eave(c, farRidge, far), eave(d, nearRidge, near), near, far], lowY);
  }

  #addGableEnd(mesh: MeshBuilder, plan: BuildingPlan, a: Point, b: Point, ridge: Point): void {
    const { building, eavesY } = plan;
    const length = distance(a, b) || 1;
    mesh.onLayer(this.#tiles.layerOf(plan.wall)).tinted(plan.tint).shaded(1).facing((b.z - a.z) / length, 0, -(b.x - a.x) / length);
    const scale = 1 / (style.bayWidthM * 2);
    const rise = (building.topY - eavesY) * scale;
    mesh.triangle(
      mesh.vertex(b.x, eavesY, b.z, 0, 0),
      mesh.vertex(a.x, eavesY, a.z, length * scale, 0),
      mesh.vertex(ridge.x, building.topY, ridge.z, length * scale * 0.5, rise),
    );
  }

  #addSlope(mesh: MeshBuilder, plan: BuildingPlan, [a, b, c, d]: readonly Point[], lowY: number): void {
    const highY = plan.building.topY;
    const length = distance(a, b) || 1;
    const run = distance(a, d) || 1;
    const rise = highY - lowY;
    const slant = Math.hypot(run, rise);
    const outX = ((b.z - a.z) / length) * (rise / slant);
    const outZ = (-(b.x - a.x) / length) * (rise / slant);
    const [u, v] = [length / SHINGLE_TILE_M, slant / SHINGLE_TILE_M];
    for (const side of [1, -1]) {
      mesh.onLayer(this.#tiles.layerOf(side > 0 ? "shingle" : "smooth")).tinted(side > 0 ? plan.roofTint : TRIM);
      mesh.shaded(side > 0 ? 1 : UNDERSIDE_SHADE).facing(outX * side, (run / slant) * side, outZ * side);
      const corners = [
        mesh.vertex(b.x, lowY, b.z, 0, 0),
        mesh.vertex(a.x, lowY, a.z, u, 0),
        mesh.vertex(d.x, highY, d.z, u, v),
        mesh.vertex(c.x, highY, c.z, 0, v),
      ];
      if (side < 0) corners.reverse();
      mesh.quad(corners[0], corners[1], corners[2], corners[3]);
    }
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
      mesh.onLayer(this.#tiles.layerOf("stucco")).tinted(tint).shaded(1).facing((b.z - a.z) / length, 0, -(b.x - a.x) / length);
      const u = length / ROOF_TILE_M;
      mesh.quad(
        mesh.vertex(b.x, bottom, b.z, 0, 0),
        mesh.vertex(a.x, bottom, a.z, u, 0),
        mesh.vertex(a.x, top, a.z, u, 0.4),
        mesh.vertex(b.x, top, b.z, 0, 0.4),
      );
    });
    this.#addSurface(mesh, [[...ring]], top, true, tint);
  }
}

function facesUp(a: Point, b: Point, c: Point): boolean {
  return (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z) > 0;
}

function between(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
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
