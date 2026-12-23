import type * as THREE from "three";

export function uploadFirst(attribute: THREE.BufferAttribute | null, count: number): void {
  if (!attribute || count === 0) return;
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}
