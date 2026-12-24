import type * as THREE from "three";
import { SOLID_ORDER } from "../../draw-order";
import { InstanceBatch } from "../instance-batch";
import type { CarDamage } from "./car-damage";

export type CarMaterials = { surface: THREE.Material; shadow: THREE.Material };
export type Harm = Pick<CarDamage, "gone" | "glass" | "dent">;

export class CarBatch extends InstanceBatch {
  readonly #paints = this.valuesFor("carPaint", 3, 1);
  readonly #states = this.valuesFor("carState", 4);
  readonly #dents = this.valuesFor("dent", 4);

  constructor(geometry: THREE.BufferGeometry, { surface, shadow }: CarMaterials, capacity: number, name = "car") {
    super(name, geometry, surface, capacity);
    this.mesh.customDepthMaterial = shadow;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = SOLID_ORDER.cars;
  }

  add(matrix: THREE.Matrix4, paint?: THREE.Color, brake = 0, seed = 0, harm?: Harm): void {
    const slot = this.place(matrix);
    if (slot === undefined) return;
    if (paint) this.#paints.setXYZ(slot, paint.r, paint.g, paint.b);
    this.#states.setXYZW(slot, brake, seed, harm?.gone ?? 0, harm?.glass ?? 0);
    if (harm) this.#dents.setXYZW(slot, harm.dent.x, harm.dent.y, harm.dent.z, harm.dent.w);
    else this.#dents.setW(slot, 0);
  }
}
