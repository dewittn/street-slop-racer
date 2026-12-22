import * as THREE from "three";

export const SOUND_COLOR = `
bool isSound( vec3 color ) {
  float low = min( color.r, min( color.g, color.b ) );
  float high = max( color.r, max( color.g, color.b ) );
  return color.r < 6e4 && color.g < 6e4 && color.b < 6e4 && low > - 6e4 && high < 6e4;
}`;

const VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}`;

type Uniforms = Record<string, THREE.IUniform>;

export class Fullscreen {
  readonly #camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly #mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly #materials: THREE.ShaderMaterial[] = [];

  constructor() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
    this.#mesh = new THREE.Mesh(geometry);
    this.#mesh.frustumCulled = false;
  }

  material(fragmentShader: string, uniforms: Uniforms, options: THREE.ShaderMaterialParameters = {}): THREE.ShaderMaterial {
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
      ...options,
    });
    this.#materials.push(material);
    return material;
  }

  draw(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.#mesh.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.#mesh, this.#camera);
  }

  dispose(): void {
    this.#mesh.geometry.dispose();
    for (const material of this.#materials) material.dispose();
  }
}
