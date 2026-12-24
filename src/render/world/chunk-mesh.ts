import { InstancedMesh, Mesh, type Material, type Object3D } from "three";
import { MeshBuilder } from "./mesh-builder";

export type Step = () => void;
export type Show = (part: Object3D) => void;
export type MeshTraits = { castShadow?: boolean; receiveShadow?: boolean; renderOrder?: number; isSolid?: boolean };
export type MeshLook = MeshTraits & { name: string; material: Material };

export interface ChunkMaker {
  readonly primers: readonly Object3D[];
  readonly reachM?: number;
  stepsFor(key: number, show: Show): Step[];
  drop?(key: number): void;
}

export function inBatches<T>(items: readonly T[], size: number, work: (item: T) => void): Step[] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) => () => {
    for (const item of items.slice(i * size, (i + 1) * size)) work(item);
  });
}

export function showing(show: Show, builder: MeshBuilder, { name, material, ...traits }: MeshLook): Step {
  return () => {
    if (!builder.isEmpty) show(meshFrom(builder, name, material, traits));
  };
}

export function primerOf({ name, material, ...traits }: MeshLook): Mesh {
  const builder = new MeshBuilder();
  const corner = builder.vertex(0, 0, 0);
  builder.triangle(corner, corner, corner);
  const mesh = meshFrom(builder, name, material, traits);
  mesh.frustumCulled = false;
  return mesh;
}

export function meshFrom(builder: MeshBuilder, name: string, material: Material, traits: MeshTraits = {}): Mesh {
  const mesh = new Mesh(builder.toGeometry(), material);
  mesh.name = name;
  mesh.castShadow = traits.castShadow ?? false;
  mesh.receiveShadow = traits.receiveShadow ?? false;
  mesh.renderOrder = traits.renderOrder ?? 0;
  mesh.userData.isSolid = traits.isSolid ?? false;
  mesh.matrixAutoUpdate = false;
  mesh.geometry.computeBoundingSphere();
  return mesh;
}

export function freeMeshes(root: Object3D): void {
  root.traverse((node) => {
    if (node instanceof InstancedMesh) node.dispose();
    else if (node instanceof Mesh) node.geometry.dispose();
  });
}
