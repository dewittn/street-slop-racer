import * as THREE from "three";

export class InstanceBatch<M extends THREE.Material = THREE.Material> {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, M>;
  readonly #capacity: number;
  readonly #values: THREE.InstancedBufferAttribute[] = [];

  constructor(name: string, geometry: THREE.BufferGeometry, material: M, capacity: number) {
    this.#capacity = capacity;
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.name = name;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  begin(): void {
    this.mesh.count = 0;
  }

  commit(): void {
    const { mesh } = this;
    mesh.visible = mesh.count > 0;
    if (!mesh.visible) return;
    uploadFirst(mesh.instanceMatrix, mesh.count);
    if (mesh.instanceColor) uploadFirst(mesh.instanceColor, mesh.count);
    for (const values of this.#values) uploadFirst(values, mesh.count);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }

  place(matrix: THREE.Matrix4): number | undefined {
    const slot = this.mesh.count;
    if (slot >= this.#capacity) return undefined;
    this.mesh.setMatrixAt(slot, matrix);
    this.mesh.count = slot + 1;
    return slot;
  }

  protected valuesFor(name: string, size: number, start = 0): THREE.InstancedBufferAttribute {
    const values = new THREE.InstancedBufferAttribute(new Float32Array(this.#capacity * size).fill(start), size).setUsage(THREE.DynamicDrawUsage);
    this.mesh.geometry.setAttribute(name, values);
    this.#values.push(values);
    return values;
  }
}

function uploadFirst(attribute: THREE.BufferAttribute, count: number): void {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}
