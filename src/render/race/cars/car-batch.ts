import * as THREE from "three";
import { SOLID_ORDER } from "../../draw-order";
import type { CarDamage } from "./car-damage";
import { uploadFirst } from "./upload";

export type CarMaterials = { surface: THREE.Material; shadow: THREE.Material };
export type Harm = Pick<CarDamage, "gone" | "glass" | "dent">;

export class CarBatch {
  readonly mesh: THREE.InstancedMesh;
  readonly #capacity: number;
  readonly #paints: THREE.InstancedBufferAttribute;
  readonly #states: THREE.InstancedBufferAttribute;
  readonly #dents: THREE.InstancedBufferAttribute;

  constructor(geometry: THREE.BufferGeometry, { surface, shadow }: CarMaterials, capacity: number) {
    this.#capacity = capacity;
    this.#paints = attach(geometry, "carPaint", new Float32Array(capacity * 3).fill(1), 3);
    this.#states = attach(geometry, "carState", new Float32Array(capacity * 4), 4);
    this.#dents = attach(geometry, "dent", new Float32Array(capacity * 4), 4);
    this.mesh = new THREE.InstancedMesh(geometry, surface, capacity);
    this.mesh.customDepthMaterial = shadow;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    this.mesh.renderOrder = SOLID_ORDER.cars;
  }

  begin(): void {
    this.mesh.count = 0;
  }

  add(matrix: THREE.Matrix4, paint?: THREE.Color, brake = 0, seed = 0, harm?: Harm): void {
    const index = this.mesh.count;
    if (index >= this.#capacity) return;
    this.mesh.setMatrixAt(index, matrix);
    if (paint) this.#paints.setXYZ(index, paint.r, paint.g, paint.b);
    this.#states.setXYZW(index, brake, seed, harm?.gone ?? 0, harm?.glass ?? 0);
    if (harm) this.#dents.setXYZW(index, harm.dent.x, harm.dent.y, harm.dent.z, harm.dent.w);
    else this.#dents.setW(index, 0);
    this.mesh.count = index + 1;
  }

  commit(): void {
    this.mesh.visible = this.mesh.count > 0;
    if (!this.mesh.visible) return;
    for (const attribute of [this.mesh.instanceMatrix, this.#paints, this.#states, this.#dents]) uploadFirst(attribute, this.mesh.count);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

function attach(geometry: THREE.BufferGeometry, name: string, values: Float32Array, size: number): THREE.InstancedBufferAttribute {
  const attribute = new THREE.InstancedBufferAttribute(values, size).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute(name, attribute);
  return attribute;
}
