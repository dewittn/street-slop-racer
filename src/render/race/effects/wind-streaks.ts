import * as THREE from "three";
import look from "../../../../config/race-look.json";
import { createRandom } from "../../../geo/random";
import { SEE_THROUGH_ORDER } from "../../draw-order";
import { blend } from "../easing";
import { prefersCalm } from "../prefers-calm";

const VERTEX = `
attribute vec4 lane;
uniform float time;
uniform float front;
uniform float span;
uniform float streakLength;
uniform float streakWidth;
varying vec2 vUv;
varying float vFade;
void main() {
  float travel = fract( lane.z + time * lane.w );
  float angle = lane.x;
  vec2 centre = vec2( cos( angle ), sin( angle ) ) * vec2( lane.y, lane.y * 0.62 ) + vec2( 0.0, 0.75 );
  vec2 across = vec2( -sin( angle ), cos( angle ) ) * position.x * streakWidth;
  float z = front + travel * span + position.z * streakLength;
  vUv = uv;
  vFade = smoothstep( 0.0, 0.2, travel ) * ( 1.0 - smoothstep( 0.6, 1.0, travel ) );
  gl_Position = projectionMatrix * modelViewMatrix * vec4( centre + across, z, 1.0 );
}`;

const FRAGMENT = `
uniform float strength;
uniform vec3 tint;
varying vec2 vUv;
varying float vFade;
void main() {
  float across = 1.0 - abs( vUv.x * 2.0 - 1.0 );
  float along = smoothstep( 0.0, 0.25, vUv.y ) * ( 1.0 - vUv.y );
  gl_FragColor = vec4( tint, across * along * vFade * strength );
}`;

const SEED = 4099;
const { windStreaks: tuning } = look;

export class WindStreaks {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly #prefersCalm = prefersCalm();
  #amount = 0;

  constructor() {
    const { color, frontZ, span, length, width } = tuning;
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        time: { value: 0 },
        strength: { value: 0 },
        front: { value: frontZ },
        span: { value: span },
        streakLength: { value: length },
        streakWidth: { value: width },
        tint: { value: new THREE.Color(color) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(streakGeometry(), material);
    this.mesh.name = "wind-streaks";
    this.mesh.matrixAutoUpdate = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = SEE_THROUGH_ORDER.windStreaks;
    this.mesh.visible = false;
  }

  update(slipstream: number, body: THREE.Matrix4, dt: number): void {
    const wanted = this.#prefersCalm ? 0 : Math.min(tuning.mostStrength, slipstream);
    this.#amount += (wanted - this.#amount) * blend(tuning.response, dt);
    const { uniforms } = this.mesh.material;
    uniforms.strength.value = this.#amount * tuning.opacity;
    uniforms.time.value += dt;
    this.mesh.matrix.copy(body);
    this.mesh.visible = this.#amount > 0.02;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

function streakGeometry(): THREE.InstancedBufferGeometry {
  const random = createRandom(SEED);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 0, 1, -0.5, 0, 1], 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const { count, lowestAngle, radius, passesPerSecond } = tuning;
  const between = ([low, high]: readonly number[]) => low + (high - low) * random();
  const lanes = Array.from({ length: count }, () => [
    between([-lowestAngle, Math.PI + lowestAngle]),
    between(radius),
    random(),
    between(passesPerSecond),
  ]);
  geometry.setAttribute("lane", new THREE.InstancedBufferAttribute(new Float32Array(lanes.flat()), 4));
  geometry.instanceCount = count;
  return geometry;
}
