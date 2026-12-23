import { BufferAttribute, Vector3, type BufferGeometry } from "three";
import type { Random } from "../../geo/random";
import type { Rgb } from "./look";
import { MeshBuilder } from "./mesh-builder";

export type Card = { base: Vector3; along: Vector3; across: Vector3; length: number; width: number; cell: number };
export type CardLight = (at: Vector3) => { normal: Vector3; shade: number };
export type Detail = { near: BufferGeometry; far: BufferGeometry };
type Bend = { pieces: number; droop: number };

const ATLAS = { columns: 4, rows: 2 };
const CELL_INSET = 0.004;
const WHITE: Rgb = [1, 1, 1];
const FLAT: Bend = { pieces: 1, droop: 0 };
const GOLDEN_SHARE = 0.618034;
const FAR_COVER = 0.88;
const FIXED = -1;

export class Foliage {
  readonly #farShare: number;
  readonly #farGrowth: number;
  readonly #near = new MeshBuilder();
  readonly #far = new MeshBuilder();
  readonly #nearFades: number[] = [];
  readonly #farFades: number[] = [];
  #count = 0;

  constructor(farShare: number) {
    this.#farShare = farShare;
    this.#farGrowth = farShare > 0 ? FAR_COVER / Math.sqrt(farShare) : 1;
  }

  add(card: Card, light: CardLight, bend = FLAT): void {
    const order = (this.#count++ * GOLDEN_SHARE) % 1;
    const staysFar = order < this.#farShare;
    const fade = staysFar ? 1 + this.#farGrowth : (order - this.#farShare) / (1 - this.#farShare);
    addCard(this.#near, this.#nearFades, card, light, bend, 1, fade);
    if (staysFar) addCard(this.#far, this.#farFades, card, light, bend, this.#farGrowth, FIXED);
  }

  toDetail(): Detail {
    return { near: withFades(this.#near, this.#nearFades), far: withFades(this.#far, this.#farFades) };
  }
}

function addCard(builder: MeshBuilder, fades: number[], card: Card, light: CardLight, { pieces, droop }: Bend, growth: number, fade: number): void {
  const { base, along, across, length, width, cell } = card;
  const u = (cell % ATLAS.columns) / ATLAS.columns;
  const v = 1 - (Math.floor(cell / ATLAS.columns) + 1) / ATLAS.rows;
  const [u0, u1] = [u + CELL_INSET, u + 1 / ATLAS.columns - CELL_INSET];
  const [v0, v1] = [v + CELL_INSET, v + 1 / ATLAS.rows - CELL_INSET];
  const centre = base.clone().addScaledVector(along, length / 2);
  let previous: [number, number] | undefined;
  for (let piece = 0; piece <= pieces; piece++) {
    const t = piece / pieces;
    const spine = base.clone().addScaledVector(along, length * t);
    spine.y -= droop * t * t * length;
    const corner = (side: number) => {
      const at = spine.clone().addScaledVector(across, (side * width) / 2);
      const { normal, shade } = light(at);
      builder.facing(normal.x, normal.y, normal.z).tinted([WHITE[0] * shade, WHITE[1] * shade, WHITE[2] * shade]);
      at.sub(centre).multiplyScalar(growth).add(centre);
      fades.push(centre.x, centre.y, centre.z, fade);
      return builder.vertex(at.x, at.y, at.z, side < 0 ? u0 : u1, v0 + (v1 - v0) * t);
    };
    const row: [number, number] = [corner(-1), corner(1)];
    if (previous) builder.quad(previous[0], previous[1], row[1], row[0]);
    previous = row;
  }
}

function withFades(builder: MeshBuilder, fades: readonly number[]): BufferGeometry {
  return builder.toGeometry().setAttribute("card", new BufferAttribute(new Float32Array(fades), 4));
}

export function randomDirection(random: Random, lowest = -1): Vector3 {
  const y = lowest + (1 - lowest) * random();
  const angle = random() * Math.PI * 2;
  const flat = Math.sqrt(1 - y * y);
  return new Vector3(Math.cos(angle) * flat, y, Math.sin(angle) * flat);
}

export function acrossFrom(along: Vector3, random: Random): Vector3 {
  return randomDirection(random).cross(along).normalize();
}
