import * as THREE from "three";
import { SunLight } from "three/addons/lights/SunLight.js";
import look from "../../../../config/race-look.json";
import { sunDirection } from "./haze";

const { sun } = look;

export class Sunlight {
  readonly group = new THREE.Group();
  readonly #sun: SunLight;

  constructor() {
    this.#sun = new SunLight(sun.color, sun.intensity);
    this.#sun.position.copy(sunDirection);
    this.#sun.castShadow = true;
    const { shadow } = this.#sun;
    shadow.mapSize.set(sun.shadowMapSize, sun.shadowMapSize);
    shadow.camera.far = sun.shadowReach;
    shadow.bias = sun.shadowBias;
    shadow.normalBias = sun.shadowNormalBias;
    shadow.radius = sun.shadowSoftness;
    this.group.add(this.#sun);
  }

  dispose(): void {
    this.#sun.dispose();
  }
}
