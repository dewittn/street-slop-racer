import * as THREE from "three";
import look from "../../../../config/race-look.json";
import { SEE_THROUGH_ORDER } from "../../draw-order";
import { InstanceBatch } from "../instance-batch";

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

export class ContactShadows extends InstanceBatch {
  readonly #strengths = this.valuesFor("strength", 1);

  constructor(capacity: number) {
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
    super(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), material, capacity);
    this.mesh.renderOrder = SEE_THROUGH_ORDER.contactShadows;
  }

  add(matrix: THREE.Matrix4, strength: number): void {
    const slot = this.place(matrix);
    if (slot !== undefined) this.#strengths.setX(slot, strength);
  }

  dispose(): void {
    super.dispose();
    this.mesh.material.dispose();
  }
}
