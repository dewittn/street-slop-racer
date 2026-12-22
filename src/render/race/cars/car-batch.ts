import * as THREE from "three";

export class CarBatch {
  readonly mesh: THREE.InstancedMesh;
  readonly #paints: THREE.InstancedBufferAttribute;
  readonly #states: THREE.InstancedBufferAttribute;

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number) {
    this.#paints = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
    this.#states = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
    this.#paints.setUsage(THREE.DynamicDrawUsage);
    this.#states.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("carPaint", this.#paints);
    geometry.setAttribute("carState", this.#states);
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
  }

  begin(): void {
    this.mesh.count = 0;
  }

  add(matrix: THREE.Matrix4, paint?: THREE.Color, brake = 0, seed = 0): void {
    const index = this.mesh.count;
    this.mesh.setMatrixAt(index, matrix);
    if (paint) this.#paints.setXYZ(index, paint.r, paint.g, paint.b);
    this.#states.setXY(index, brake, seed);
    this.mesh.count = index + 1;
  }

  commit(): void {
    this.mesh.visible = this.mesh.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.#paints.needsUpdate = true;
    this.#states.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}
