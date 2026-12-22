import * as THREE from "three";
import look from "../../../../config/race-look.json";
import { sunDirection } from "./sky";

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const { sun, sky } = look;

export class Sunlight {
  readonly group = new THREE.Group();
  readonly #sun: THREE.DirectionalLight;
  readonly #right = new THREE.Vector3().crossVectors(WORLD_UP, sunDirection).normalize();
  readonly #up = new THREE.Vector3().crossVectors(sunDirection, this.#right).normalize();
  readonly #center = new THREE.Vector3();

  constructor() {
    this.#sun = new THREE.DirectionalLight(sun.color, sun.intensity);
    this.#sun.castShadow = true;
    const { shadow } = this.#sun;
    shadow.mapSize.set(sun.shadowMapSize, sun.shadowMapSize);
    shadow.camera.left = shadow.camera.bottom = -sun.shadowReach;
    shadow.camera.right = shadow.camera.top = sun.shadowReach;
    shadow.camera.near = 1;
    shadow.camera.far = sun.distance * 2;
    shadow.bias = sun.shadowBias;
    shadow.normalBias = sun.shadowNormalBias;
    shadow.radius = sun.shadowSoftness;
    const hemisphere = new THREE.HemisphereLight(sky.hemisphere.above, sky.hemisphere.below, sky.hemisphere.intensity);
    this.group.add(this.#sun, this.#sun.target, hemisphere);
  }

  follow(x: number, y: number, z: number, viewX: number, viewZ: number): void {
    this.#center.set(x + viewX * sun.shadowAhead, y, z + viewZ * sun.shadowAhead);
    this.#snap(this.#right);
    this.#snap(this.#up);
    this.#sun.target.position.copy(this.#center);
    this.#sun.position.copy(this.#center).addScaledVector(sunDirection, sun.distance);
  }

  dispose(): void {
    this.#sun.dispose();
  }

  #snap(axis: THREE.Vector3): void {
    const texel = (sun.shadowReach * 2) / sun.shadowMapSize;
    const along = this.#center.dot(axis);
    this.#center.addScaledVector(axis, Math.round(along / texel) * texel - along);
  }
}
