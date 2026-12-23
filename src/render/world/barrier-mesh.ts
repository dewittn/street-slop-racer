import type { Material, Mesh } from "three";
import type { Point } from "../../geo/projection";
import type { EndWall, Post } from "../../world/barriers";
import type { City } from "../../world/city";
import { ChunkGroups, type ChunkLayout } from "./chunk-layout";
import { inBatches, primerOf, showing, type ChunkMaker, type MeshLook, type Show, type Step } from "./chunk-mesh";
import { linear, look } from "./look";
import { MeshBuilder, type Surface } from "./mesh-builder";
import { photoLayer } from "./surface/photo-files";

type Section = { post: Post; outX: number; outZ: number };
type Piece = { from: Section; to: Section; isFirst: boolean; isLast: boolean };
type Corner = readonly [out: number, rise: number];

const { barriers: style } = look;
const CONCRETE: Surface = { photo: photoLayer("concrete") };
const PIECES_PER_STEP = 40;

export class BarrierMaker implements ChunkMaker {
  readonly primers: readonly Mesh[];
  readonly #pieces: ChunkGroups<Piece>;
  readonly #endWalls: ChunkGroups<EndWall>;
  readonly #look: MeshLook;

  constructor({ barriers }: City, layout: ChunkLayout, material: Material) {
    const pieces = barriers.runs.flatMap(({ posts, side }) => piecesOf(posts, side));
    this.#pieces = new ChunkGroups(layout, pieces, ({ from, to }) => middleOf(from.post, to.post));
    this.#endWalls = new ChunkGroups(layout, barriers.endWalls, ({ a, b }) => middleOf(a, b));
    this.#look = { name: "barriers", material, castShadow: true, receiveShadow: true };
    this.primers = [primerOf(this.#look)];
  }

  stepsFor(key: number, show: Show): Step[] {
    const pieces = this.#pieces.at(key);
    const endWalls = this.#endWalls.at(key);
    if (pieces.length + endWalls.length === 0) return [];
    const builder = new MeshBuilder();
    builder.covered(CONCRETE).shaded(1);
    return [
      ...inBatches(pieces, PIECES_PER_STEP, (piece) => addPiece(builder, piece)),
      ...inBatches(endWalls, PIECES_PER_STEP, (wall) => addEndWall(builder, wall)),
      showing(show, builder, this.#look),
    ];
  }
}

function piecesOf(posts: readonly Post[], side: 1 | -1): Piece[] {
  const sections = posts.map((post, i): Section => {
    const before = posts[Math.max(0, i - 1)];
    const after = posts[Math.min(posts.length - 1, i + 1)];
    const length = Math.hypot(after.x - before.x, after.z - before.z) || 1;
    return { post, outX: (-(after.z - before.z) / length) * side, outZ: ((after.x - before.x) / length) * side };
  });
  return sections.slice(1).map((to, i) => ({ from: sections[i], to, isFirst: i === 0, isLast: i === sections.length - 2 }));
}

function addPiece(builder: MeshBuilder, piece: Piece): void {
  const { from, to, isFirst, isLast } = piece;
  const outline = style.outline as unknown as readonly Corner[];
  builder.tinted(linear(look.bridges.concrete));
  sweep(builder, piece, outline);
  if (from.post.bank + to.post.bank > 0) addBank(builder, piece);
  if (isFirst) cap(builder, from, to, outline);
  if (isLast) cap(builder, to, from, outline);
  const isFullHeight = Math.min(from.post.rise, to.post.rise) === 1;
  if (from.post.isRaised && to.post.isRaised && isFullHeight) addRail(builder, piece);
}

function addBank(builder: MeshBuilder, { from, to, isFirst, isLast }: Piece): void {
  const [near, far] = style.bankOutM;
  const outline: readonly Corner[] = [[near, 0], [near, 1], [far, 1], [far, 0]];
  const asHighAsLand = (section: Section): Section => ({ ...section, post: { ...section.post, rise: section.post.bank + style.bankOverM } });
  const [start, end] = [asHighAsLand(from), asHighAsLand(to)];
  sweep(builder, { from: start, to: end, isFirst, isLast }, outline);
  if (isFirst) cap(builder, start, end, outline);
  if (isLast) cap(builder, end, start, outline);
}

function addRail(builder: MeshBuilder, piece: Piece): void {
  const { railOutM, railBottomM, railTopM, railWidthM, postM, postSpacingM, postFromM } = style;
  const { from, to } = piece;
  const [near, far] = [railOutM - railWidthM / 2, railOutM + railWidthM / 2];
  builder.tinted(linear(look.bridges.rail));
  sweep(builder, piece, [[near, railBottomM], [near, railTopM], [far, railTopM], [far, railBottomM], [near, railBottomM]]);
  const count = Math.max(1, Math.round(Math.hypot(to.post.x - from.post.x, to.post.z - from.post.z) / postSpacingM));
  const height = railBottomM - postFromM;
  for (let i = 0; i < count; i++) {
    const at = (a: number, b: number) => a + ((b - a) * (i + 0.5)) / count;
    const x = at(from.post.x + from.outX * railOutM, to.post.x + to.outX * railOutM);
    const z = at(from.post.z + from.outZ * railOutM, to.post.z + to.outZ * railOutM);
    builder.box(x, at(from.post.y, to.post.y) + postFromM + height / 2, z, postM, height, postM);
  }
}

function sweep(builder: MeshBuilder, { from, to }: Piece, outline: readonly Corner[]): void {
  const isMirrored = (to.post.x - from.post.x) * from.outZ - (to.post.z - from.post.z) * from.outX < 0;
  for (let i = 1; i < outline.length; i++) {
    const [low, high] = [outline[i - 1], outline[i]];
    const [out, up] = [high[0] - low[0], high[1] - low[1]];
    const length = Math.hypot(out, up) || 1;
    const face = ({ outX, outZ }: Section) => builder.facing((-up / length) * outX, out / length, (-up / length) * outZ);
    face(from);
    const [a, b] = [corner(builder, from, low), corner(builder, from, high)];
    face(to);
    const [c, d] = [corner(builder, to, high), corner(builder, to, low)];
    if (isMirrored) builder.quad(d, c, b, a);
    else builder.quad(a, b, c, d);
  }
}

function cap(builder: MeshBuilder, end: Section, inner: Section, outline: readonly Corner[]): void {
  const [x, z] = [end.post.x - inner.post.x, end.post.z - inner.post.z];
  const length = Math.hypot(x, z) || 1;
  builder.facing(x / length, 0, z / length);
  const corners = outline.map((at) => corner(builder, end, at));
  const isMirrored = x * end.outZ - z * end.outX > 0;
  for (let i = 2; i < corners.length; i++) {
    if (isMirrored) builder.triangle(corners[0], corners[i], corners[i - 1]);
    else builder.triangle(corners[0], corners[i - 1], corners[i]);
  }
}

function corner(builder: MeshBuilder, { post, outX, outZ }: Section, [out, rise]: Corner): number {
  return builder.vertex(post.x + outX * out, post.y + (rise > 0 ? rise * post.rise : rise), post.z + outZ * out);
}

function addEndWall(builder: MeshBuilder, { a, b, foot, top, dirX, dirZ }: EndWall): void {
  builder.tinted(linear(look.bridges.underside));
  for (const facing of [1, -1]) {
    builder.facing(dirX * facing, 0, dirZ * facing);
    const [near, far] = facing === 1 ? [a, b] : [b, a];
    const low = [builder.vertex(near.x, foot, near.z), builder.vertex(far.x, foot, far.z)];
    const high = [builder.vertex(near.x, top, near.z), builder.vertex(far.x, top, far.z)];
    builder.quad(low[0], high[0], high[1], low[1]);
  }
}

function middleOf(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
}
