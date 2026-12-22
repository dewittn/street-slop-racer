import { InstancedMesh, Mesh, type BufferGeometry, type Material, type Object3D, type Texture } from "three";

type Disposable = { dispose(): void };

export class ResourceBin {
  readonly #items = new Set<Disposable>();

  keep<T extends Material | Texture | BufferGeometry>(item: T): T {
    this.#items.add(item);
    return item;
  }

  keepTree(root: Object3D): void {
    root.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      this.#items.add(node.geometry as BufferGeometry);
      for (const material of [node.material].flat() as Material[]) this.#items.add(material);
      if (node instanceof InstancedMesh) this.#items.add(node);
    });
  }

  dispose(): void {
    for (const item of this.#items) item.dispose();
    this.#items.clear();
  }
}
