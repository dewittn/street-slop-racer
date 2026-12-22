import { Mesh, type Material } from "three";
import type { Point } from "../../geo/projection";
import { look } from "./look";
import { MeshBuilder } from "./mesh-builder";

export type MeshTraits = { castShadow?: boolean; receiveShadow?: boolean; renderOrder?: number };

export class ChunkLayout {
  readonly #half: number;
  readonly #perSide: number;

  constructor(half: number) {
    this.#half = half;
    this.#perSide = Math.max(1, Math.round((half * 2) / look.chunkM));
  }

  keyAt({ x, z }: Point): number {
    return this.#slot(z) * this.#perSide + this.#slot(x);
  }

  #slot(value: number): number {
    const slot = Math.floor(((value + this.#half) / (this.#half * 2)) * this.#perSide);
    return Math.min(this.#perSide - 1, Math.max(0, slot));
  }
}

export class ChunkField {
  readonly #layout: ChunkLayout;
  readonly #builders = new Map<number, MeshBuilder>();

  constructor(layout: ChunkLayout) {
    this.#layout = layout;
  }

  at(point: Point): MeshBuilder {
    const key = this.#layout.keyAt(point);
    const known = this.#builders.get(key);
    if (known) return known;
    const builder = new MeshBuilder();
    this.#builders.set(key, builder);
    return builder;
  }

  toMeshes(name: string, material: Material, traits: MeshTraits = {}): Mesh[] {
    return [...this.#builders.values()]
      .filter((builder) => !builder.isEmpty)
      .map((builder) => meshFrom(builder, name, material, traits));
  }
}

export function meshFrom(builder: MeshBuilder, name: string, material: Material, traits: MeshTraits = {}): Mesh {
  const mesh = new Mesh(builder.toGeometry(), material);
  mesh.name = name;
  mesh.castShadow = traits.castShadow ?? false;
  mesh.receiveShadow = traits.receiveShadow ?? false;
  mesh.renderOrder = traits.renderOrder ?? 0;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
