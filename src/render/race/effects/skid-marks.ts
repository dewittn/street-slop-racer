import * as THREE from "three";
import look from "../../../../config/race-look.json";
import { SEE_THROUGH_ORDER } from "../../draw-order";

export type SkidTrail = { isActive: boolean; left: THREE.Vector3; right: THREE.Vector3; center: THREE.Vector3; darkness: number };

const VERTICES_PER_QUAD = 4;
const { capacity, minStep, maxStep, width, life, lift, opacity } = look.skidMarks;

const VERTEX = `
attribute vec3 mark;
varying float vAlpha;
varying float vAcross;
uniform float now;
uniform float life;
#include <common>
#include <fog_pars_vertex>
void main() {
  float age = ( now - mark.x ) / life;
  vAlpha = mark.y * clamp( 1.0 - age * age, 0.0, 1.0 );
  vAcross = mark.z;
  vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = `
varying float vAlpha;
varying float vAcross;
uniform float opacity;
#include <common>
#include <fog_pars_fragment>
void main() {
  float edge = 1.0 - smoothstep( 0.62, 1.0, abs( vAcross ) );
  float tread = 0.82 + 0.18 * cos( vAcross * 12.0 );
  float alpha = vAlpha * edge * tread * opacity;
  #ifdef USE_FOG
    alpha *= 1.0 - smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  if ( alpha < 0.004 ) discard;
  gl_FragColor = vec4( vec3( 0.012, 0.012, 0.014 ), alpha );
}`;

export class SkidMarks {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly #positions: THREE.BufferAttribute;
  readonly #marks: THREE.BufferAttribute;
  readonly #across = new THREE.Vector3();
  readonly #left = new THREE.Vector3();
  readonly #right = new THREE.Vector3();
  #next = 0;
  #now = 0;

  constructor() {
    const geometry = new THREE.BufferGeometry();
    this.#positions = new THREE.BufferAttribute(new Float32Array(capacity * VERTICES_PER_QUAD * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.#marks = new THREE.BufferAttribute(new Float32Array(capacity * VERTICES_PER_QUAD * 3).fill(-1e6), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("position", this.#positions);
    geometry.setAttribute("mark", this.#marks);
    geometry.setIndex(quadIndices(capacity));
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        now: { value: 0 },
        life: { value: life },
        opacity: { value: opacity },
      },
      transparent: true,
      depthWrite: false,
      fog: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = "skid-marks";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = SEE_THROUGH_ORDER.skidMarks;
  }

  static createTrail(): SkidTrail {
    return { isActive: false, left: new THREE.Vector3(), right: new THREE.Vector3(), center: new THREE.Vector3(), darkness: 0 };
  }

  tick(dt: number): void {
    this.#now += dt;
    this.mesh.material.uniforms.now.value = this.#now;
  }

  extend(trail: SkidTrail, point: THREE.Vector3, darkness: number): void {
    if (darkness <= 0) {
      trail.isActive = false;
      return;
    }
    if (!trail.isActive) {
      this.#startTrail(trail, point);
      return;
    }
    const gap = trail.center.distanceTo(point);
    if (gap < minStep) return;
    if (gap > maxStep) {
      this.#startTrail(trail, point);
      return;
    }
    this.#across.subVectors(point, trail.center);
    this.#across.set(-this.#across.z, 0, this.#across.x).normalize().multiplyScalar(width / 2);
    this.#left.copy(point).sub(this.#across);
    this.#right.copy(point).add(this.#across);
    this.#left.y += lift;
    this.#right.y += lift;
    if (trail.darkness > 0) this.#pushQuad(trail, darkness);
    trail.left.copy(this.#left);
    trail.right.copy(this.#right);
    trail.center.copy(point);
    trail.darkness = darkness;
  }

  clear(): void {
    this.tick(life * 2);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  #startTrail(trail: SkidTrail, point: THREE.Vector3): void {
    trail.isActive = true;
    trail.center.copy(point);
    trail.darkness = 0;
  }

  #pushQuad(trail: SkidTrail, darkness: number): void {
    const first = this.#next * VERTICES_PER_QUAD;
    this.#next = (this.#next + 1) % capacity;
    this.#writeVertex(first, trail.left, trail.darkness, -1);
    this.#writeVertex(first + 1, trail.right, trail.darkness, 1);
    this.#writeVertex(first + 2, this.#left, darkness, -1);
    this.#writeVertex(first + 3, this.#right, darkness, 1);
    for (const buffer of [this.#positions, this.#marks]) {
      buffer.addUpdateRange(first * 3, VERTICES_PER_QUAD * 3);
      buffer.needsUpdate = true;
    }
  }

  #writeVertex(index: number, { x, y, z }: THREE.Vector3, darkness: number, side: number): void {
    this.#positions.setXYZ(index, x, y, z);
    this.#marks.setXYZ(index, this.#now, darkness, side);
  }
}

function quadIndices(quads: number): THREE.BufferAttribute {
  const indices = new Uint32Array(quads * 6);
  for (let quad = 0; quad < quads; quad++) {
    const first = quad * VERTICES_PER_QUAD;
    indices.set([first, first + 1, first + 2, first + 2, first + 1, first + 3], quad * 6);
  }
  return new THREE.BufferAttribute(indices, 1);
}
