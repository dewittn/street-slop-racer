import * as THREE from "three";
import look from "../../../../config/race-look.json";
import { SEE_THROUGH_ORDER } from "../../draw-order";
import { uploadFirst } from "./upload";

const VERTEX = `
varying vec2 vUv;
varying float vStrength;
attribute float strength;
#include <common>
#include <fog_pars_vertex>
void main() {
  vUv = uv * 2.0 - 1.0;
  vStrength = strength;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = `
varying vec2 vUv;
varying float vStrength;
uniform float opacity;
#include <common>
#include <fog_pars_fragment>
void main() {
  vec2 edge = 1.0 - smoothstep( vec2( 0.42 ), vec2( 1.0 ), abs( vUv ) );
  float alpha = edge.x * edge.y * vStrength * opacity;
  gl_FragColor = vec4( vec3( 0.02, 0.022, 0.03 ), alpha );
  #ifdef USE_FOG
    gl_FragColor.a *= 1.0 - smoothstep( fogNear, fogFar, vFogDepth );
  #endif
}`;

export class ContactShadows {
  readonly mesh: THREE.InstancedMesh;
  readonly #strengths: THREE.InstancedBufferAttribute;

  constructor(capacity: number) {
    const geometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.#strengths = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("strength", this.#strengths);
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), opacity: { value: look.cars.contactShadow } },
      transparent: true,
      depthWrite: false,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = SEE_THROUGH_ORDER.contactShadows;
    this.mesh.count = 0;
  }

  begin(): void {
    this.mesh.count = 0;
  }

  add(matrix: THREE.Matrix4, strength: number): void {
    this.mesh.setMatrixAt(this.mesh.count, matrix);
    this.#strengths.setX(this.mesh.count, strength);
    this.mesh.count += 1;
  }

  commit(): void {
    for (const attribute of [this.mesh.instanceMatrix, this.#strengths]) uploadFirst(attribute, this.mesh.count);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
