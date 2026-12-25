import { InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry } from "three";
import { createRandom, rangeOf } from "../../geo/random";
import type { Prop } from "../../world/city";
import type { MeshLook } from "./chunk-mesh";
import { look } from "./look";

export type PropLook = MeshLook & { geometry: BufferGeometry; locals?: readonly Matrix4[] };
export type Fit = { across: number; up: number };
export type FitOf = (prop: Prop) => Fit;
type Bed = { fitOf: FitOf; props: readonly Prop[]; meshes: readonly InstancedMesh[]; locals: readonly (Matrix4 | undefined)[] };
type Spot = { bed: Bed; slot: number };
type Fall = { prop: Prop; axis: Vector3; elapsed: number; spots: Spot[] };

const { props: style } = look;
const UP = new Vector3(0, 1, 0);
const BOUNCE = 0.09;
const SEED_STRIDE = 7919;

export class PropField {
  readonly #beds = new Map<number, Bed[]>();
  readonly #falls = new Map<number, Fall>();
  readonly #broken = new Set<number>();
  readonly #matrix = new Matrix4();
  readonly #turn = new Quaternion();
  readonly #tilt = new Quaternion();
  readonly #position = new Vector3();
  readonly #scale = new Vector3();

  plant(key: number, looks: readonly PropLook[], props: readonly Prop[], fitOf: FitOf = usualFit): InstancedMesh[] {
    const locals = looks[0].locals ?? [undefined];
    const meshes = looks.map(({ name, geometry, material, castShadow = false, receiveShadow = false, renderOrder = 0 }) => {
      const mesh = new InstancedMesh(geometry, material, props.length * locals.length);
      return Object.assign(mesh, { name, castShadow, receiveShadow, renderOrder, matrixAutoUpdate: false });
    });
    for (const mesh of meshes) mesh.instanceMatrix = meshes[0].instanceMatrix;
    const bed = { fitOf, props, meshes, locals };
    this.#bedsAt(key).push(bed);
    props.forEach((prop, slot) => {
      if (this.#broken.has(prop.id)) this.#fell(prop, style.toppleSeconds).spots.push({ bed, slot });
      this.#place(prop, { bed, slot });
    });
    for (const mesh of meshes) mesh.computeBoundingSphere();
    return meshes;
  }

  uproot(key: number): void {
    const gone = new Set(this.#beds.get(key));
    this.#beds.delete(key);
    for (const [id, { spots }] of this.#falls) {
      if (spots.some(({ bed }) => gone.has(bed))) this.#falls.delete(id);
    }
  }

  update(broken: ReadonlySet<number>, dt: number): void {
    for (const id of broken) {
      if (!this.#broken.has(id)) this.#topple(id);
    }
    for (const id of this.#broken) {
      if (!broken.has(id)) this.#raise(id);
    }
    for (const fall of this.#falls.values()) {
      if (fall.elapsed >= style.toppleSeconds) continue;
      fall.elapsed = Math.min(style.toppleSeconds, fall.elapsed + dt);
      this.#move(fall);
    }
  }

  #topple(id: number): void {
    this.#broken.add(id);
    for (const bed of [...this.#beds.values()].flat()) {
      const slot = bed.props.findIndex((prop) => prop.id === id);
      if (slot >= 0) this.#fell(bed.props[slot], 0).spots.push({ bed, slot });
    }
  }

  #raise(id: number): void {
    this.#broken.delete(id);
    const fall = this.#falls.get(id);
    this.#falls.delete(id);
    if (fall) this.#move(fall);
  }

  #fell(prop: Prop, elapsed: number): Fall {
    const fall = this.#falls.get(prop.id) ?? { prop, axis: fallAxis(prop.id), elapsed, spots: [] };
    this.#falls.set(prop.id, fall);
    return fall;
  }

  #move({ prop, spots }: Fall): void {
    for (const spot of spots) {
      this.#place(prop, spot);
      spot.bed.meshes[0].instanceMatrix.needsUpdate = true;
    }
  }

  #place(prop: Prop, { bed: { fitOf, meshes, locals }, slot }: Spot): void {
    this.#turn.setFromAxisAngle(UP, -prop.heading).premultiply(this.#tiltOf(prop.id));
    const { across, up } = fitOf(prop);
    this.#scale.set(across, up, across);
    this.#position.set(prop.x, prop.y, prop.z);
    locals.forEach((local, copy) => {
      this.#matrix.compose(this.#position, this.#turn, this.#scale);
      if (local) this.#matrix.multiply(local);
      meshes[0].setMatrixAt(slot * locals.length + copy, this.#matrix);
    });
  }

  #tiltOf(id: number): Quaternion {
    const fall = this.#falls.get(id);
    if (!fall) return this.#tilt.identity();
    return this.#tilt.setFromAxisAngle(fall.axis, style.toppleAngle * fallCurve(fall.elapsed / style.toppleSeconds));
  }

  #bedsAt(key: number): Bed[] {
    const beds = this.#beds.get(key) ?? [];
    this.#beds.set(key, beds);
    return beds;
  }
}

export function usualFit(prop: Prop): Fit {
  return { across: prop.scale, up: prop.scale * stretchOf(prop) };
}

function stretchOf({ id, kind }: Prop): number {
  return kind === "tree" ? rangeOf(style.treeStretch, createRandom(id * SEED_STRIDE)) : 1;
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
