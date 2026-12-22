import type { Point } from "../../geo/projection";
import roads from "../../../config/roads.json";
import type { City } from "../../world/city";
import type { RoadEdge } from "../../world/road-network";
import { distance } from "../../geo/polyline";
import type { ChunkField } from "./chunk-field";
import type { JunctionShapes } from "./junction-shapes";
import { linear, look, shade, type Rgb } from "./look";
import { layStrip, spread, terrainNormal, type Column, type Covered, type StreetFrame, type Uv } from "./street-frame";
import type { Surface } from "./mesh-builder";
import { photoLayer } from "./surface/photo-files";

export type StreetFields = { sidewalk: ChunkField; asphalt: ChunkField };
export type StreetFrames = ReadonlyMap<number, StreetFrame>;

type Outline = { points: readonly Point[]; lift: number; surface: Surface; colour: Rgb; field: ChunkField };

const { streets: style } = look;
const DIRECTION_LIFT_M = 0.008;
const SIDEWALK_WIDTH_M = roads.sidewalkWidthM;
const SEEDS = 251;
const SLABS: Surface = { photo: photoLayer("pavement") };
const KERB: Surface = { photo: photoLayer("concrete"), pattern: 1 };
const ASPHALT: Surface = { photo: photoLayer("asphalt") };
const BRICK: Surface = { photo: photoLayer("paving-brick") };
const inWorld: Uv = ({ x, z }) => [x, z];
const alongStreet: Uv = (_, s, offset) => [offset, s];

export class StreetMesher {
  readonly #city: City;
  readonly #frames: StreetFrames;
  readonly #shapes: JunctionShapes;
  readonly #fields: StreetFields;

  constructor(city: City, frames: StreetFrames, shapes: JunctionShapes, fields: StreetFields) {
    this.#city = city;
    this.#frames = frames;
    this.#shapes = shapes;
    this.#fields = fields;
  }

  build(): void {
    for (const frame of this.#frames.values()) {
      if (frame.edge.hasSidewalk && !frame.edge.isBridge) this.#laySidewalks(frame);
      this.#layAsphalt(frame);
    }
    for (const node of this.#city.network.nodes) {
      if (node.edges.length > 1) this.#fillJunction(node.id);
    }
  }

  #laySidewalks(frame: StreetFrame): void {
    const { edge } = frame;
    const { dirX } = edge.line.at(edge.line.length / 2);
    const lift = style.lifts.sidewalk + DIRECTION_LIFT_M * dirX * dirX;
    const inner = edge.halfWidth;
    const outer = inner + SIDEWALK_WIDTH_M;
    const kerb = linear(style.kerb);
    const slab = linear(style.sidewalk);
    const sunk = { colour: slab, drop: style.coveredDropM };
    const face = shade(kerb, style.kerbFaceShade);
    const kerbside: Column[] = [
      { offset: inner - style.kerbFaceM, colour: shade(face, style.kerbFaceShade), lean: -style.kerbLean },
      { offset: inner, colour: face, lean: -style.kerbLean },
      { offset: inner + 0.01, colour: kerb },
      { offset: inner + style.kerbM, colour: kerb },
    ];
    const surface: Column[] = [
      { offset: inner + style.kerbM, colour: shade(slab, 0.8) },
      { offset: inner + style.kerbM + 0.12, colour: slab },
      { offset: (inner + outer) / 2, colour: slab },
      { offset: outer, colour: shade(slab, 0.86) },
      { offset: outer + 0.02, colour: shade(slab, 0.6), drop: style.vergeSkirtM },
    ];
    const uv: Uv = (_, s, offset) => [Math.abs(offset) - inner, s];
    const strip = { from: 0, to: edge.line.length, lift, uv, isCovered: this.#coveredBeside(edge) };
    if (this.#isInsideCrossing(edge)) {
      this.#widenCrossing(frame, outer);
      return;
    }
    for (const { columns, paving } of [{ columns: kerbside, paving: KERB }, { columns: surface, paving: SLABS }]) {
      const right = columns.map((column) => ({ ...column, whenCovered: sunk }));
      const left = right.map((column) => ({ ...column, offset: -column.offset, lean: -(column.lean ?? 0) })).reverse();
      const surface = { ...paving, seed: edge.id % SEEDS };
      for (const side of [left, right]) layStrip(this.#fields.sidewalk, frame, { ...strip, surface, columns: side });
    }
  }

  #coveredBeside(edge: RoadEdge): Covered {
    const { length } = edge.line;
    return (point, s) => {
      if (Math.min(s, length - s) > style.crossingReachM) return false;
      return this.#city.roads
        .hitsNear(point, style.crossingReachM / 2)
        .some((hit) => hit.edge !== edge && !hit.edge.isBridge && hit.distance < hit.edge.halfWidth - style.coverMarginM);
    };
  }

  #isInsideCrossing({ line, from, to }: RoadEdge): boolean {
    const { nodes } = this.#city.network;
    return line.length < style.crossingEdgeM && nodes[from].edges.length > 2 && nodes[to].edges.length > 2;
  }

  #widenCrossing(frame: StreetFrame, outer: number): void {
    const { edge } = frame;
    const columns = spread(-outer, outer, style.columnM, linear(style.asphalt));
    layStrip(this.#fields.asphalt, frame, { from: 0, to: edge.line.length, columns, lift: style.lifts.sidewalk, surface: ASPHALT, uv: inWorld });
  }

  #layAsphalt(frame: StreetFrame): void {
    const { edge } = frame;
    const surface = surfaceOf(edge);
    layStrip(this.#fields.asphalt, frame, {
      from: 0,
      to: edge.line.length,
      columns: asphaltColumns(edge, surface.colour),
      lift: style.lifts.asphalt,
      surface: surface.paving,
      uv: alongStreet,
      isCovered: this.#coveredBeside(edge),
    });
  }

  #fillJunction(nodeId: number): void {
    const arms = this.#shapes.armsAt(nodeId);
    const widest = [...arms].sort((a, b) => b.halfWidth - a.halfWidth)[0];
    const paving = junctionPaving(arms.map(({ edge }) => edge));
    this.#fill(nodeId, {
      points: this.#shapes.asphaltOutline(nodeId),
      lift: style.lifts.junction,
      surface: paving.surface,
      colour: linear(paving.colour),
      field: this.#fields.asphalt,
    });
    if (widest.edge.isBridge) return;
    for (const wedge of this.#shapes.sidewalkWedges(nodeId, SIDEWALK_WIDTH_M)) {
      const lift = style.lifts.sidewalk - DIRECTION_LIFT_M;
      const field = this.#fields.sidewalk;
      this.#fill(nodeId, { points: wedge, lift, surface: SLABS, colour: linear(style.sidewalk), field }, false);
    }
  }

  #fill(nodeId: number, { points, lift, surface, colour, field }: Outline, isClosed = true): void {
    const node = this.#city.network.nodes[nodeId];
    const border = subdivided(points, isClosed);
    const rings = Math.max(1, Math.ceil(Math.max(...border.map((point) => distance(point, node))) / style.junctionRowM));
    const builder = field.at(node).covered(surface).tinted(colour).shaded(1);
    const heightAt = this.#heightNear(nodeId);
    const add = (point: Point) => {
      builder.facing(...terrainNormal(this.#city.ground, point));
      return builder.vertex(point.x, heightAt(point) + lift, point.z, point.x, point.z);
    };
    const centre = add(node);
    let inner = border.map(() => centre);
    for (let ring = 1; ring <= rings; ring++) {
      const t = ring / rings;
      const outer = border.map(({ x, z }) => add({ x: node.x + (x - node.x) * t, z: node.z + (z - node.z) * t }));
      const last = isClosed ? outer.length : outer.length - 1;
      for (let i = 0; i < last; i++) {
        const j = (i + 1) % outer.length;
        builder.triangle(inner[i], outer[j], outer[i]);
        if (ring > 1) builder.triangle(inner[i], inner[j], outer[j]);
      }
      inner = outer;
    }
  }

  #heightNear(nodeId: number): (point: Point) => number {
    const arms = this.#shapes.armsAt(nodeId);
    const { terrain } = this.#city.ground;
    if (!arms.some(({ edge }) => edge.isBridge)) return ({ x, z }) => terrain.at(x, z);
    return (point) => {
      const nearest = arms
        .map(({ edge }) => ({ edge, ...edge.line.nearest(point) }))
        .sort((a, b) => a.distance - b.distance)[0];
      return this.#frames.get(nearest.edge.id)?.heightAt(point, nearest.s) ?? terrain.at(point.x, point.z);
    };
  }
}

function junctionPaving(edges: readonly RoadEdge[]): { surface: Surface; colour: string } {
  if (edges.filter(isBrickLane).length > 1) return { surface: BRICK, colour: style.brick };
  const isAlley = edges.every(({ rank }) => rank === 0);
  return { surface: ASPHALT, colour: isAlley ? style.alley : style.asphalt };
}

function surfaceOf(edge: RoadEdge): { colour: Rgb; paving: Surface } {
  if (isBrickLane(edge)) return { colour: linear(style.brick), paving: BRICK };
  const lanes = edge.lanesForward + edge.lanesBackward;
  const isLaneCentred = edge.rank === 0 || (edge.isOneway && lanes % 2 === 1);
  const colour = linear(edge.rank === 0 ? style.alley : style.asphalt);
  return { colour, paving: { ...ASPHALT, pattern: isLaneCentred ? 2 : 1, seed: edge.id % SEEDS } };
}

export function isBrickLane({ line, rank, isOneway }: RoadEdge): boolean {
  const chord = distance(line.points[0], line.points[line.points.length - 1]);
  return rank > 0 && isOneway && chord > 1 && line.length / chord > style.brickSinuosity;
}

function asphaltColumns({ halfWidth, rank }: RoadEdge, colour: Rgb): Column[] {
  if (rank === 0) return spread(-halfWidth, halfWidth, style.columnM, colour);
  const gutter = shade(colour, style.gutterShade);
  const inner = halfWidth - style.gutterM;
  const kerbside = { colour: gutter, whenCovered: { colour, drop: 0 } };
  return [{ offset: -halfWidth, ...kerbside }, ...spread(-inner, inner, style.columnM, colour), { offset: halfWidth, ...kerbside }];
}

function subdivided(points: readonly Point[], isClosed: boolean): Point[] {
  const last = isClosed ? points.length : points.length - 1;
  const result: Point[] = [];
  for (let i = 0; i < last; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const pieces = Math.max(1, Math.ceil(distance(a, b) / style.junctionRowM));
    for (let piece = 0; piece < pieces; piece++) {
      result.push({ x: a.x + ((b.x - a.x) * piece) / pieces, z: a.z + ((b.z - a.z) * piece) / pieces });
    }
  }
  if (!isClosed) result.push(points[last]);
  return result;
}
