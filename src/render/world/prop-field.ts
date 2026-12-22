import { InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material } from "three";
import { createRandom } from "../../geo/random";
import type { Prop } from "../../world/city";
import type { ChunkLayout } from "./chunk-field";
import { look } from "./look";

export type PropPart = { mesh: InstancedMesh; index: number; local?: Matrix4 };
type Fall = { prop: Prop; axis: Vector3; elapsed: number };

const { props: style } = look;
const UP = new Vector3(0, 1, 0);
const BOUNCE = 0.09;
const SEED_STRIDE = 7919;

export class PropField {
  readonly #layout: ChunkLayout;
  readonly #parts = new Map<number, { prop: Prop; parts: PropPart[] }>();
  readonly #falls = new Map<number, Fall>();
  readonly #matrix = new Matrix4();
  readonly #turn = new Quaternion();
  readonly #tilt = new Quaternion();
  readonly #position = new Vector3();
  readonly #scale = new Vector3();

  constructor(layout: ChunkLayout) {
    this.#layout = layout;
  }

  plant(name: string, props: readonly Prop[], geometry: BufferGeometry, material: Material, locals: readonly Matrix4[] = []): InstancedMesh[] {
    const copies = Math.max(1, locals.length);
    return this.#byChunk(props).map((group) => {
      const mesh = new InstancedMesh(geometry, material, group.length * copies);
      mesh.name = name;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.forEach((prop, i) => {
        for (let copy = 0; copy < copies; copy++) this.#register(prop, { mesh, index: i * copies + copy, local: locals[copy] });
      });
      mesh.computeBoundingSphere();
      return mesh;
    });
  }

  partsOf(propId: number): readonly PropPart[] {
    return this.#parts.get(propId)?.parts ?? [];
  }

  update(broken: ReadonlySet<number>, dt: number): void {
    for (const id of broken) {
      const known = this.#parts.get(id);
      if (known && !this.#falls.has(id)) this.#falls.set(id, { prop: known.prop, axis: fallAxis(id), elapsed: 0 });
    }
    for (const [id, fall] of this.#falls) {
      if (!broken.has(id)) this.#standUp(id, fall.prop);
      else if (fall.elapsed < style.toppleSeconds) this.#topple(id, fall, dt);
    }
  }

  #topple(id: number, fall: Fall, dt: number): void {
    fall.elapsed = Math.min(style.toppleSeconds, fall.elapsed + dt);
    const angle = style.toppleAngle * fallCurve(fall.elapsed / style.toppleSeconds);
    this.#place(id, fall.prop, this.#tilt.setFromAxisAngle(fall.axis, angle));
  }

  #standUp(id: number, prop: Prop): void {
    this.#falls.delete(id);
    this.#place(id, prop, this.#tilt.identity());
  }

  #register(prop: Prop, part: PropPart): void {
    const known = this.#parts.get(prop.id);
    if (known) known.parts.push(part);
    else this.#parts.set(prop.id, { prop, parts: [part] });
    this.#write(prop, part, this.#tilt.identity());
  }

  #place(id: number, prop: Prop, tilt: Quaternion): void {
    for (const part of this.partsOf(id)) {
      this.#write(prop, part, tilt);
      part.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  #write(prop: Prop, { mesh, index, local }: PropPart, tilt: Quaternion): void {
    this.#turn.setFromAxisAngle(UP, -prop.heading).premultiply(tilt);
    this.#matrix.compose(this.#position.set(prop.x, prop.y, prop.z), this.#turn, this.#scale.setScalar(prop.scale));
    if (local) this.#matrix.multiply(local);
    mesh.setMatrixAt(index, this.#matrix);
  }

  #byChunk(props: readonly Prop[]): Prop[][] {
    const groups = new Map<number, Prop[]>();
    for (const prop of props) {
      const key = this.#layout.keyAt(prop);
      const group = groups.get(key);
      if (group) group.push(prop);
      else groups.set(key, [prop]);
    }
    return [...groups.values()];
  }
}

function fallAxis(id: number): Vector3 {
  const angle = createRandom(id * SEED_STRIDE)() * Math.PI * 2;
  return new Vector3(Math.cos(angle), 0, Math.sin(angle));
}

function fallCurve(t: number): number {
  const landed = 0.72;
  if (t < landed) return (t / landed) ** 2;
  return 1 - BOUNCE * Math.sin(((t - landed) / (1 - landed)) * Math.PI);
}
