import * as THREE from "three";
import look from "../../../../config/race-look.json";

type Place = { x: number; y: number; z: number };

const { sightMarginM } = look.cars.traffic;

export class Sight {
  readonly #view = new THREE.Matrix4();
  readonly #frustum = new THREE.Frustum();
  readonly #around = new THREE.Sphere(new THREE.Vector3(), sightMarginM);
  readonly #eye = new THREE.Vector3();

  aim(camera: THREE.PerspectiveCamera): void {
    camera.updateMatrixWorld();
    this.#eye.copy(camera.position);
    this.#frustum.setFromProjectionMatrix(this.#view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  }

  rangeTo({ x, y, z }: Place): number {
    return Math.hypot(x - this.#eye.x, y - this.#eye.y, z - this.#eye.z);
  }

  covers({ x, y, z }: Place): boolean {
    this.#around.center.set(x, y, z);
    return this.#frustum.intersectsSphere(this.#around);
  }
}
