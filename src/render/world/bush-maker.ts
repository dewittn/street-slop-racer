import { InstancedMesh, Matrix4, Quaternion, Vector3 } from "three";
import type { Point } from "../../geo/projection";
import type { City } from "../../world/city";
import type { Bush } from "../../world/planting";
import type { ChunkLayout } from "./chunk-layout";
import type { ChunkMaker, MeshLook, Show, Step } from "./chunk-mesh";
import { look } from "./look";
import type { ResourceBin } from "./resource-bin";
import { leafTint } from "./surface/leaf-material";
import { createShrubModel } from "./tree-models";

const { shrub, foliage } = look.props;
const UP = new Vector3(0, 1, 0);
const SEED_ROW = 65536;
const DECIMETRES = 10;

export class BushMaker implements ChunkMaker {
  readonly primers: readonly InstancedMesh[];
  readonly reachM = foliage.bushesReachM;
  readonly #city: City;
  readonly #layout: ChunkLayout;
  readonly #look: MeshLook;
  readonly #model = createShrubModel().near;
  readonly #meshes = new Map<number, InstancedMesh>();

  constructor(city: City, layout: ChunkLayout, leaves: MeshLook, bin: ResourceBin) {
    this.#city = city;
    this.#layout = layout;
    this.#look = { ...leaves, name: "bushes" };
    const primer = this.#plant([{ x: 0, y: 0, z: 0, heading: 0, scale: 0 }]);
    primer.frustumCulled = false;
    bin.keepTree(primer);
    this.primers = [primer];
  }

  stepsFor(key: number, show: Show): Step[] {
    const bushes: Bush[] = [];
    const growing = this.#city.props.bushCells(this.#layout.boxOf(key)).map((cell) => () => void bushes.push(...cell()));
    return [
      ...growing,
      () => {
        if (bushes.length === 0) return;
        const mesh = this.#plant(bushes);
        this.#meshes.set(key, mesh);
        show(mesh);
      },
    ];
  }

  drop(key: number): void {
    this.#meshes.delete(key);
  }

  update(viewer: Point): void {
    for (const [key, mesh] of this.#meshes) mesh.visible = this.#layout.gapTo(key, viewer) <= foliage.farToM + foliage.farMarginM;
  }

  #plant(bushes: readonly Bush[]): InstancedMesh {
    const { material, ...traits } = this.#look;
    const mesh = Object.assign(new InstancedMesh(this.#model, material, bushes.length), { ...traits, matrixAutoUpdate: false });
    mesh.userData.isCutout = true;
    const [matrix, turn, position, scale] = [new Matrix4(), new Quaternion(), new Vector3(), new Vector3()];
    bushes.forEach(({ x, y, z, heading, scale: size }, i) => {
      turn.setFromAxisAngle(UP, -heading);
      mesh.setMatrixAt(i, matrix.compose(position.set(x, y, z), turn, scale.setScalar(size)));
      mesh.setColorAt(i, leafTint(shrub.leafTints, Math.round(x * DECIMETRES) * SEED_ROW + Math.round(z * DECIMETRES)));
    });
    mesh.computeBoundingSphere();
    return mesh;
  }
}
