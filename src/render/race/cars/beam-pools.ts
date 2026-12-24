import * as THREE from "three";
import settings from "../../../../config/city-lights.json";
import { SEE_THROUGH_ORDER } from "../../draw-order";
import type { LightsLook } from "../../mood";
import type { LampPlaces } from "./car-lights";
import { uploadFirst } from "./upload";

const { aheadM, behindM, halfWidthM, liftM } = settings.beamPool;

const VERTEX = `
attribute vec2 strength;
varying vec2 vPlace;
varying vec2 vStrength;
#include <common>
#include <fog_pars_vertex>
void main() {
  vPlace = uv;
  vStrength = strength;
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = `
varying vec2 vPlace;
varying vec2 vStrength;
uniform vec3 headLight;
uniform vec3 tailLight;
#include <common>
#include <fog_pars_fragment>
void main() {
  float along = vPlace.y;
  float across = vPlace.x;
  float ahead = clamp( along, 0.0, 1.0 );
  float spread = mix( 0.3, 0.95, ahead );
  float beam = smoothstep( 0.02, 0.16, along ) * pow( 1.0 - ahead, 1.6 ) * ( 1.0 - smoothstep( spread * 0.35, spread, abs( across ) ) );
  float behind = clamp( - along, 0.0, 1.0 );
  float trail = smoothstep( 0.04, 0.25, - along ) * pow( 1.0 - behind, 2.0 ) * ( 1.0 - smoothstep( 0.2, 0.75, abs( across ) ) );
  vec3 light = headLight * beam * vStrength.x + tailLight * trail * vStrength.y;
  #ifdef USE_FOG
    light *= 1.0 - hazeAmount();
  #endif
  gl_FragColor = vec4( light, 1.0 );
}`;

export class BeamPools {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly #strengths: THREE.InstancedBufferAttribute;
  readonly #matrix = new THREE.Matrix4();
  readonly #local = new THREE.Matrix4();

  constructor(capacity: number, look: LightsLook["cars"]) {
    const geometry = poolGeometry();
    this.#strengths = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("strength", this.#strengths);
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        headLight: { value: new THREE.Color(look.headColor).multiplyScalar(look.headPool) },
        tailLight: { value: new THREE.Color(look.tailColor).multiplyScalar(look.tailPool) },
      },
      fog: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = SEE_THROUGH_ORDER.beamPools;
    this.mesh.count = 0;
  }

  begin(): void {
    this.mesh.count = 0;
  }

  add(chassis: THREE.Matrix4, { head, tail }: LampPlaces, headShare: number, tailShare: number): void {
    const index = this.mesh.count++;
    this.#local.makeTranslation(0, liftM, (head.z + tail.z) / 2);
    this.mesh.setMatrixAt(index, this.#matrix.multiplyMatrices(chassis, this.#local));
    this.#strengths.setXY(index, headShare, tailShare);
  }

  commit(): void {
    for (const attribute of [this.mesh.instanceMatrix, this.#strengths]) uploadFirst(attribute, this.mesh.count);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}

function poolGeometry(): THREE.BufferGeometry {
  const quad = (near: number, far: number, isAhead: boolean): number[][] => {
    const sign = isAhead ? 1 : -1;
    const corner = (side: number, reach: number, share: number) => [side * halfWidthM, 0, -sign * reach, side, sign * share];
    const [a, b, c, d] = [corner(-1, near, 0), corner(1, near, 0), corner(1, far, 1), corner(-1, far, 1)];
    return isAhead ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
  };
  const halfCarM = 2;
  const corners = [...quad(halfCarM, halfCarM + aheadM, true), ...quad(halfCarM, halfCarM + behindM, false)];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(corners.flatMap(([x, y, z]) => [x, y, z]), 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(corners.flatMap(([, , , u, v]) => [u, v]), 2));
  return geometry;
}
