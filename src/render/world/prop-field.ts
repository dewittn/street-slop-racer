import { InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry } from "three";
import { createRandom } from "../../geo/random";
import type { Prop } from "../../world/city";
import type { MeshLook } from "./chunk-mesh";
import { look } from "./look";

export type PropPart = { mesh: InstancedMesh; index: number; local?: Matrix4 };
export type PropLook = MeshLook & { geometry: BufferGeometry; locals?: readonly Matrix4[] };
type Fall = { axis: Vector3; elapsed: number };

const { props: style } = look;
const UP = new Vector3(0, 1, 0);
const BOUNCE = 0.09;
const SEED_STRIDE = 7919;

export class PropField {
  readonly #planted = new Map<number, { prop: Prop; parts: PropPart[] }>();
  readonly #falls = new Map<number, Fall>();
  #broken: ReadonlySet<number> = new Set();
  readonly #matrix = new Matrix4();
  readonly #turn = new Quaternion();
  readonly #tilt = new Quaternion();
  readonly #position = new Vector3();
  readonly #scale = new Vector3();

  plant({ name, geometry, material, castShadow = false, receiveShadow = false, locals = [] }: PropLook, props: readonly Prop[]): InstancedMesh {
    const copies = Math.max(1, locals.length);
    const mesh = new InstancedMesh(geometry, material, props.length * copies);
    Object.assign(mesh, { name, castShadow, receiveShadow, matrixAutoUpdate: false });
    props.forEach((prop, i) => {
      const parts = Array.from({ length: copies }, (_, copy) => ({ mesh, index: i * copies + copy, local: locals[copy] }));
      this.#register(prop, parts);
    });
    mesh.computeBoundingSphere();
    return mesh;
  }

  uproot(props: readonly Prop[]): void {
    for (const { id } of props) {
      this.#planted.delete(id);
      this.#falls.delete(id);
    }
  }

  update(broken: ReadonlySet<number>, dt: number): void {
    this.#broken = broken;
    for (const id of broken) {
      if (this.#planted.has(id) && !this.#falls.has(id)) this.#falls.set(id, { axis: fallAxis(id), elapsed: 0 });
    }
    for (const [id, fall] of this.#falls) {
      if (!broken.has(id)) this.#falls.delete(id);
      else if (fall.elapsed >= style.toppleSeconds) continue;
      fall.elapsed = Math.min(style.toppleSeconds, fall.elapsed + dt);
      this.#place(id);
    }
  }

  #register(prop: Prop, parts: readonly PropPart[]): void {
    const known = this.#planted.get(prop.id);
    if (known) known.parts.push(...parts);
    else this.#planted.set(prop.id, { prop, parts: [...parts] });
    if (this.#broken.has(prop.id) && !this.#falls.has(prop.id)) {
      this.#falls.set(prop.id, { axis: fallAxis(prop.id), elapsed: style.toppleSeconds });
    }
    for (const part of parts) this.#write(prop, part);
  }

  #place(id: number): void {
    const known = this.#planted.get(id);
    if (!known) return;
    for (const part of known.parts) {
      this.#write(known.prop, part);
      part.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  #write(prop: Prop, { mesh, index, local }: PropPart): void {
    this.#turn.setFromAxisAngle(UP, -prop.heading).premultiply(this.#tiltOf(prop.id));
    this.#matrix.compose(this.#position.set(prop.x, prop.y, prop.z), this.#turn, this.#scale.setScalar(prop.scale));
    if (local) this.#matrix.multiply(local);
    mesh.setMatrixAt(index, this.#matrix);
  }

  #tiltOf(id: number): Quaternion {
    const fall = this.#falls.get(id);
    if (!fall) return this.#tilt.identity();
    return this.#tilt.setFromAxisAngle(fall.axis, style.toppleAngle * fallCurve(fall.elapsed / style.toppleSeconds));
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
