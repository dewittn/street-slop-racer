import * as THREE from "three";
import look from "../../../../config/race-look.json";

const FACES = 6;
const { reflections } = look;

export class Surroundings {
  readonly #renderer: THREE.WebGLRenderer;
  readonly #scene: THREE.Scene;
  readonly #hidden: readonly THREE.Object3D[];
  readonly #cube = new THREE.WebGLCubeRenderTarget(reflections.size, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  readonly #eyes = new THREE.CubeCamera(reflections.near, reflections.far, this.#cube);
  #face = 0;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, hidden: readonly THREE.Object3D[]) {
    this.#renderer = renderer;
    this.#scene = scene;
    this.#hidden = hidden;
    this.#eyes.coordinateSystem = renderer.coordinateSystem;
    this.#eyes.updateCoordinateSystem();
  }

  get texture(): THREE.Texture {
    return this.#cube.texture;
  }

  look(x: number, y: number, z: number, faces = 1): void {
    const { shadowMap } = this.#renderer;
    const wasVisible = this.#hidden.map(({ visible }) => visible);
    for (const part of this.#hidden) part.visible = false;
    shadowMap.autoUpdate = false;
    this.#eyes.position.set(x, y + reflections.height, z);
    this.#eyes.updateMatrixWorld();
    for (let i = 0; i < faces; i++) this.#drawNextFace();
    this.#renderer.setRenderTarget(null);
    shadowMap.autoUpdate = true;
    this.#hidden.forEach((part, index) => (part.visible = wasVisible[index]));
  }

  lookAround(x: number, y: number, z: number): void {
    this.look(x, y, z, FACES);
  }

  dispose(): void {
    this.#cube.dispose();
  }

  #drawNextFace(): void {
    this.#renderer.setRenderTarget(this.#cube, this.#face);
    this.#renderer.render(this.#scene, this.#eyes.children[this.#face] as THREE.PerspectiveCamera);
    this.#face = (this.#face + 1) % FACES;
  }
}
