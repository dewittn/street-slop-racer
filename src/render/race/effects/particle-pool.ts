import * as THREE from "three";
import { rangeOf, type Random } from "../../../geo/random";
import { VEIL } from "../veil";

export type ParticleStyle = {
  life: number[];
  size: number[];
  growth: number;
  alpha: number;
  drag: number;
  gravity: number;
  stretch: number;
  bounce: number;
  color: string;
  fadeTo: string;
  brightness?: number;
};

type PoolLook = { fragmentShader: string; clearance: number; uniforms?: Record<string, THREE.IUniform> };
type Swatch = { from: THREE.Color; to: THREE.Color };

const VERTEX = `
#define NEAREST_SHARE 0.4
uniform float clearance;
attribute vec3 center;
attribute vec3 motion;
attribute vec4 look;
attribute vec4 tint;
varying vec2 vUv;
varying vec4 vTint;
varying float vAbove;
varying float vHaze;
#include <common>
#include <fog_pars_vertex>
void main() {
  vUv = position.xy * 2.0;
  vTint = tint;
  vHaze = smoothstep( 1.0, 2.0, look.x );
  vec4 mvPosition = viewMatrix * vec4( center, 1.0 );
  vec2 corner;
  vec2 along = ( viewMatrix * vec4( motion, 0.0 ) ).xy;
  float pace = length( along );
  if ( look.z > 0.0 && pace > 0.001 ) {
    vec2 axis = along / pace;
    float reach = look.x + pace * look.z;
    corner = axis * position.y * reach + vec2( axis.y, - axis.x ) * position.x * look.x;
  } else {
    float c = cos( look.y );
    float s = sin( look.y );
    corner = mat2( c, s, - s, c ) * position.xy * look.x;
    vUv = mat2( c, s, - s, c ) * vUv;
  }
  mvPosition.xy += corner;
  vAbove = center.y + viewMatrix[ 1 ][ 0 ] * corner.x + viewMatrix[ 1 ][ 1 ] * corner.y - look.w;
  gl_Position = projectionMatrix * mvPosition;
  float lift = min( look.x * clearance, - mvPosition.z * ( 1.0 - NEAREST_SHARE ) );
  vec4 raised = projectionMatrix * ( mvPosition + vec4( 0.0, 0.0, lift, 0.0 ) );
  gl_Position.z = raised.z / raised.w * gl_Position.w;
  vTint.a *= mix( 1.0, smoothstep( 1.2, 5.5, - mvPosition.z ), step( look.z, 0.0 ) );
  #include <fog_vertex>
}`;

const HIDDEN_SIZE = 0;
const NO_FLOOR_Y = -1e5;
const STEP_LIMIT_S = 0.05;

export class ParticlePool {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly #capacity: number;
  readonly #random: Random;
  readonly #centers: Float32Array;
  readonly #motions: Float32Array;
  readonly #looks: Float32Array;
  readonly #tints: Float32Array;
  readonly #ages: Float32Array;
  readonly #lives: Float32Array;
  readonly #floors: Float32Array;
  readonly #sizes: Float32Array;
  readonly #styles: (ParticleStyle | undefined)[];
  readonly #swatches = new Map<ParticleStyle, Swatch>();
  readonly #buffers: THREE.InstancedBufferAttribute[] = [];
  #next = 0;
  #alive = 0;

  constructor(capacity: number, { fragmentShader, clearance, uniforms }: PoolLook, random: Random) {
    this.#capacity = capacity;
    this.#random = random;
    this.#centers = new Float32Array(capacity * 3);
    this.#motions = new Float32Array(capacity * 3);
    this.#looks = new Float32Array(capacity * 4);
    this.#tints = new Float32Array(capacity * 4);
    this.#ages = new Float32Array(capacity).fill(1);
    this.#lives = new Float32Array(capacity);
    this.#floors = new Float32Array(capacity);
    this.#sizes = new Float32Array(capacity);
    this.#styles = new Array<ParticleStyle | undefined>(capacity).fill(undefined);

    const geometry = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geometry.setIndex(quad.getIndex());
    geometry.setAttribute("position", quad.getAttribute("position"));
    this.#attach(geometry, "center", this.#centers, 3);
    this.#attach(geometry, "motion", this.#motions, 3);
    this.#attach(geometry, "look", this.#looks, 4);
    this.#attach(geometry, "tint", this.#tints, 4);
    geometry.instanceCount = capacity;
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), clearance: { value: clearance }, ...uniforms },
      ...VEIL,
      fog: true,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  emit(style: ParticleStyle, at: THREE.Vector3, vx: number, vy: number, vz: number, scale = 1, floorY = NO_FLOOR_Y): void {
    const index = this.#next;
    this.#next = (index + 1) % this.#capacity;
    this.#styles[index] = style;
    this.#ages[index] = 0;
    this.#lives[index] = rangeOf(style.life, this.#random);
    this.#floors[index] = floorY;
    this.#sizes[index] = rangeOf(style.size, this.#random) * scale;
    at.toArray(this.#centers, index * 3);
    this.#motions[index * 3] = vx;
    this.#motions[index * 3 + 1] = vy;
    this.#motions[index * 3 + 2] = vz;
    this.#looks[index * 4 + 1] = this.#random() * Math.PI * 2;
    this.#looks[index * 4 + 2] = style.stretch;
    this.#looks[index * 4 + 3] = floorY;
    this.#alive = Math.max(this.#alive, 1);
  }

  update(dt: number): void {
    if (this.#alive === 0) {
      this.mesh.visible = false;
      return;
    }
    const step = Math.min(dt, STEP_LIMIT_S);
    this.#alive = 0;
    for (let index = 0; index < this.#capacity; index++) {
      const style = this.#styles[index];
      if (style) this.#advance(index, style, step);
    }
    for (const buffer of this.#buffers) buffer.needsUpdate = true;
    this.mesh.visible = true;
  }

  clear(): void {
    this.#styles.fill(undefined);
    for (let index = 0; index < this.#capacity; index++) this.#looks[index * 4] = HIDDEN_SIZE;
    for (const buffer of this.#buffers) buffer.needsUpdate = true;
    this.#alive = 0;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  #attach(geometry: THREE.InstancedBufferGeometry, name: string, array: Float32Array, size: number): void {
    const buffer = new THREE.InstancedBufferAttribute(array, size).setUsage(THREE.DynamicDrawUsage);
    this.#buffers.push(buffer);
    geometry.setAttribute(name, buffer);
  }

  #advance(index: number, style: ParticleStyle, dt: number): void {
    this.#ages[index] += dt;
    const progress = this.#ages[index] / this.#lives[index];
    if (progress >= 1) {
      this.#styles[index] = undefined;
      this.#looks[index * 4] = HIDDEN_SIZE;
      return;
    }
    this.#alive += 1;
    this.#move(index, style, dt);
    this.#looks[index * 4] = this.#sizes[index] * (1 + (style.growth - 1) * Math.sqrt(progress));
    const { from, to } = this.#swatchFor(style);
    const at = index * 4;
    this.#tints[at] = from.r + (to.r - from.r) * progress;
    this.#tints[at + 1] = from.g + (to.g - from.g) * progress;
    this.#tints[at + 2] = from.b + (to.b - from.b) * progress;
    this.#tints[at + 3] = style.alpha * Math.min(1, progress * 5) * (1 - progress) ** 1.4;
  }

  #move(index: number, style: ParticleStyle, dt: number): void {
    const at = index * 3;
    const slow = Math.exp(-style.drag * dt);
    this.#motions[at] *= slow;
    this.#motions[at + 1] = this.#motions[at + 1] * slow - style.gravity * dt;
    this.#motions[at + 2] *= slow;
    for (let axis = 0; axis < 3; axis++) this.#centers[at + axis] += this.#motions[at + axis] * dt;
    if (this.#centers[at + 1] > this.#floors[index]) return;
    this.#centers[at + 1] = this.#floors[index];
    this.#motions[at + 1] = Math.abs(this.#motions[at + 1]) * style.bounce;
  }

  #swatchFor(style: ParticleStyle): Swatch {
    const known = this.#swatches.get(style);
    if (known) return known;
    const { color, fadeTo, brightness = 1 } = style;
    const swatch = { from: new THREE.Color(color).multiplyScalar(brightness), to: new THREE.Color(fadeTo).multiplyScalar(brightness) };
    this.#swatches.set(style, swatch);
    return swatch;
  }
}
