import type { Ground } from "../../world/ground";
import { look, type Rgb } from "./look";
import type { MeshBuilder } from "./mesh-builder";

export type LandVertex = { x: number; y: number; z: number; normal: Rgb; share: readonly number[]; tone: Rgb };
export type LandCell = readonly [nearLeft: LandVertex, nearRight: LandVertex, farLeft: LandVertex, farRight: LandVertex];

const { cutPieces: COUNT, cutFootM, land } = look.terrain;
const SIDES = [
  { across: 0, down: -1, from: [0, 0], to: [1, 0] },
  { across: 1, down: 0, from: [1, 0], to: [1, 1] },
  { across: 0, down: 1, from: [1, 1], to: [0, 1] },
  { across: -1, down: 0, from: [0, 1], to: [0, 0] },
] as const;

export class LandCuts {
  readonly #ground: Ground;

  constructor(ground: Ground) {
    this.#ground = ground;
  }

  open(builder: MeshBuilder, cell: LandCell): boolean {
    const roads = new Map<number, number>();
    for (let piece = 0; piece < COUNT ** 2; piece++) {
      const road = this.#roadUnder(cell, piece % COUNT, Math.floor(piece / COUNT));
      if (road !== undefined) roads.set(piece, road);
    }
    if (roads.size === 0) return false;
    this.#layPieces(builder, cell, roads);
    for (const [piece, road] of roads) this.#wallIn(builder, cell, piece, road - cutFootM);
    return true;
  }

  #roadUnder(cell: LandCell, column: number, row: number): number | undefined {
    const { x, y, z } = blended(cell, (column + 0.5) / COUNT, (row + 0.5) / COUNT);
    return this.#ground.deckBelow(x, z, y);
  }

  #layPieces(builder: MeshBuilder, cell: LandCell, roads: ReadonlyMap<number, number>): void {
    const laid = new Map<number, number>();
    const corner = (column: number, row: number) => {
      const key = row * (COUNT + 1) + column;
      const index = laid.get(key) ?? put(builder, blended(cell, column / COUNT, row / COUNT));
      laid.set(key, index);
      return index;
    };
    for (let piece = 0; piece < COUNT ** 2; piece++) {
      if (roads.has(piece)) continue;
      const [column, row] = [piece % COUNT, Math.floor(piece / COUNT)];
      builder.quad(corner(column, row + 1), corner(column + 1, row + 1), corner(column + 1, row), corner(column, row));
    }
  }

  #wallIn(builder: MeshBuilder, cell: LandCell, piece: number, foot: number): void {
    const [column, row] = [piece % COUNT, Math.floor(piece / COUNT)];
    for (const { across, down, from, to } of SIDES) {
      if (this.#roadUnder(cell, column + across, row + down) !== undefined) continue;
      const [a, b] = [from, to].map(([right, far]) => blended(cell, (column + right) / COUNT, (row + far) / COUNT));
      const face = (vertex: LandVertex, y: number) => put(builder, { ...vertex, y, normal: [-across, 0, -down], share: land.urban });
      builder.quad(face(b, b.y), face(a, a.y), face(a, foot), face(b, foot));
    }
  }
}

export function put(builder: MeshBuilder, { x, y, z, normal, share, tone }: LandVertex): number {
  builder.facing(...normal).tinted(tone).blended(share[0], share[1], share[2], share[3]);
  return builder.vertex(x, y, z);
}

function blended([nearLeft, nearRight, farLeft, farRight]: LandCell, across: number, down: number): LandVertex {
  return mixed(mixed(nearLeft, nearRight, across), mixed(farLeft, farRight, across), down);
}

function mixed(a: LandVertex, b: LandVertex, t: number): LandVertex {
  const mix = (from: number, to: number) => from + (to - from) * t;
  const mixAll = (from: Rgb, to: Rgb): Rgb => [mix(from[0], to[0]), mix(from[1], to[1]), mix(from[2], to[2])];
  return {
    x: mix(a.x, b.x),
    y: mix(a.y, b.y),
    z: mix(a.z, b.z),
    normal: mixAll(a.normal, b.normal),
    share: a.share.map((part, i) => mix(part, b.share[i])),
    tone: mixAll(a.tone, b.tone),
  };
}
