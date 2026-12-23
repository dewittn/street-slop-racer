import settings from "../../../config/road-grades.json";
import { deckHeightAt, type Deck } from "../../world/bridges";
import { DeckEnds } from "../../world/deck-ends";
import type { Ground } from "../../world/ground";
import { look, type Rgb } from "./look";
import type { MeshBuilder } from "./mesh-builder";

export type LandVertex = { x: number; y: number; z: number; normal: Rgb; share: readonly number[]; tone: Rgb };
export type LandCell = readonly [nearLeft: LandVertex, nearRight: LandVertex, farLeft: LandVertex, farRight: LandVertex];
export type LandBuilders = { land: MeshBuilder; walls: MeshBuilder };
type Node = { vertex: LandVertex; out: number; roadY: number };
type Corner = { node: Node; index?: number };

const { pieces } = settings.slopes;
const { cutEdgeM, cutFootM, cutUnderM } = look.terrain;
const FULL_DEPTH_M = 0.3;
const CLEAR_M = 1;
const TILT_M = 0.6;
const LEAST_WALL_M = 0.02;

export class LandCuts {
  readonly #ground: Ground;
  readonly #ends: DeckEnds;

  constructor(ground: Ground) {
    this.#ground = ground;
    this.#ends = new DeckEnds(ground.decks);
  }

  open(builders: LandBuilders, cell: LandCell): boolean {
    const [{ x, z }, , , far] = cell;
    const middle = { x: (x + far.x) / 2, z: (z + far.z) / 2 };
    const isShaped = this.#ground.terrain.isShapedAt(middle.x, middle.z);
    const decks = this.#ground.decksNear(middle.x, middle.z, (far.x - x) / 2);
    const highest = Math.max(...cell.map(({ y }) => y));
    const low = decks.filter((deck) => deckHeightAt(deck, deck.line.nearest(middle).s) < highest + CLEAR_M);
    if (!isShaped && low.length === 0) return false;
    const nodes = Array.from({ length: (pieces + 1) ** 2 }, (_, i) => {
      const vertex = this.#shaped(blended(cell, (i % (pieces + 1)) / pieces, Math.floor(i / (pieces + 1)) / pieces), isShaped);
      return { vertex, ...this.#roadAt(vertex, low) };
    });
    if (!isShaped && nodes.every(({ out, roadY, vertex }) => out >= 0 || vertex.y < roadY)) return false;
    this.#layPieces(builders, nodes);
    return true;
  }

  #shaped(vertex: LandVertex, isShaped: boolean): LandVertex {
    const { terrain } = this.#ground;
    const { x, y, z } = vertex;
    const depth = isShaped ? terrain.depthAt(x, z) : 0;
    if (depth === 0) return vertex;
    const share = Math.min(1, depth / FULL_DEPTH_M);
    const [slopeX, slopeZ] = [
      (terrain.at(x + TILT_M, z) - terrain.at(x - TILT_M, z)) / (TILT_M * 2),
      (terrain.at(x, z + TILT_M) - terrain.at(x, z - TILT_M)) / (TILT_M * 2),
    ];
    const scale = 1 / Math.hypot(slopeX, 1, slopeZ);
    return { ...vertex, y: Math.min(y, mix(y, terrain.at(x, z), share)), normal: mixAll(vertex.normal, [-slopeX * scale, scale, -slopeZ * scale], share) };
  }

  #roadAt(vertex: LandVertex, decks: readonly Deck[]): { out: number; roadY: number } {
    let [out, roadY] = [CLEAR_M, Infinity];
    for (const deck of decks) {
      const nearest = deck.line.nearest(vertex);
      const halfWidth = this.#ends.halfWidthAt(deck, nearest, vertex);
      if (halfWidth === undefined) continue;
      const beyond = nearest.distance - halfWidth - cutEdgeM;
      const height = deckHeightAt(deck, nearest.s);
      if (beyond > CLEAR_M || height > vertex.y + cutUnderM) continue;
      out = Math.min(out, beyond);
      roadY = Math.min(roadY, height);
    }
    return { out, roadY };
  }

  #layPieces({ land, walls }: LandBuilders, nodes: readonly Node[]): void {
    const laid = new Map<Node, number>();
    const indexOf = ({ node, index }: Corner) => {
      if (index !== undefined) return index;
      const known = laid.get(node) ?? put(land, node.vertex);
      laid.set(node, known);
      return known;
    };
    for (let piece = 0; piece < pieces ** 2; piece++) {
      const start = Math.floor(piece / pieces) * (pieces + 1) + (piece % pieces);
      const around = [nodes[start + pieces + 1], nodes[start + pieces + 2], nodes[start + 1], nodes[start]];
      const { corners, edge } = kept(around, land);
      layFan(land, corners.map(indexOf));
      layFan(land, sunk(around).map((node) => put(land, { ...node.vertex, y: footOf(node) })));
      if (edge.length === 2) wallBetween(walls, edge[0], edge[1]);
    }
  }
}

function layFan(land: MeshBuilder, corners: readonly number[]): void {
  for (let i = 2; i < corners.length; i++) land.triangle(corners[0], corners[i - 1], corners[i]);
}

function sunk(around: readonly Node[]): Node[] {
  return around.flatMap((node, i) => {
    const next = around[(i + 1) % around.length];
    const own = node.out < 0 ? [node] : [];
    return node.out < 0 === next.out < 0 ? own : [...own, nodeBetween(node, next)];
  });
}

function footOf({ vertex, roadY }: Node): number {
  return Math.min(vertex.y, roadY - cutFootM);
}

function kept(around: readonly Node[], land: MeshBuilder): { corners: Corner[]; edge: Node[] } {
  const corners: Corner[] = [];
  const edge: Node[] = [];
  around.forEach((node, i) => {
    const next = around[(i + 1) % around.length];
    if (node.out >= 0) corners.push({ node });
    if (node.out >= 0 === next.out >= 0) return;
    const crossing = nodeBetween(node, next);
    corners.push({ node: crossing, index: put(land, crossing.vertex) });
    if (node.out >= 0) edge.unshift(crossing);
    else edge.push(crossing);
  });
  return { corners, edge };
}

function nodeBetween(a: Node, b: Node): Node {
  const [first, second] = a.out < b.out ? [a, b] : [b, a];
  const vertex = mixed(first.vertex, second.vertex, first.out / (first.out - second.out));
  return { vertex, out: 0, roadY: Math.min(a.roadY, b.roadY) };
}

function wallBetween(walls: MeshBuilder, from: Node, to: Node): void {
  const [a, b] = [from.vertex, to.vertex];
  if (Math.max(a.y - footOf(from), b.y - footOf(to)) < LEAST_WALL_M) return;
  const length = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  walls.facing(-(b.z - a.z) / length, 0, (b.x - a.x) / length);
  const [start, end] = [from, to].map((node) => {
    const { x, y, z } = node.vertex;
    return { low: walls.vertex(x, footOf(node), z), high: walls.vertex(x, y, z) };
  });
  walls.quad(start.low, end.low, end.high, start.high);
}

export function put(builder: MeshBuilder, { x, y, z, normal, share, tone }: LandVertex): number {
  builder.facing(...normal).tinted(tone).blended(share[0], share[1], share[2], share[3]);
  return builder.vertex(x, y, z);
}

function blended([nearLeft, nearRight, farLeft, farRight]: LandCell, across: number, down: number): LandVertex {
  return mixed(mixed(nearLeft, nearRight, across), mixed(farLeft, farRight, across), down);
}

function mixed(a: LandVertex, b: LandVertex, t: number): LandVertex {
  return {
    x: mix(a.x, b.x, t),
    y: mix(a.y, b.y, t),
    z: mix(a.z, b.z, t),
    normal: mixAll(a.normal, b.normal, t),
    share: a.share.map((part, i) => mix(part, b.share[i], t)),
    tone: mixAll(a.tone, b.tone, t),
  };
}

function mix(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

function mixAll(from: Rgb, to: Rgb, t: number): Rgb {
  return [mix(from[0], to[0], t), mix(from[1], to[1], t), mix(from[2], to[2], t)];
}
