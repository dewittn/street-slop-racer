import * as THREE from "three";
import look from "../../../../config/race-look.json";
import { SEE_THROUGH_ORDER } from "../../draw-order";
import { InstanceBatch } from "../instance-batch";
import type { CarRig } from "./car-rig";

type Shape = Pick<CarRig, "chassis" | "motion" | "outline" | "height">;

const { shadowHalfWidth, shadowHalfLength, contactShadow } = look.cars;
const LIFT_M = 0.04;
const FADE_HEIGHT_M = 2.5;
const UPRIGHT = 0.8;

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
  readonly #matrix = new THREE.Matrix4();
  readonly #turn = new THREE.Quaternion();
  readonly #euler = new THREE.Euler(0, 0, 0, "YXZ");
  readonly #at = new THREE.Vector3();
  readonly #scale = new THREE.Vector3();

  constructor(capacity: number) {
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), opacity: { value: contactShadow } },
      transparent: true,
      depthWrite: false,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    super("contact-shadows", new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), material, capacity);
    this.mesh.renderOrder = SEE_THROUGH_ORDER.contactShadows;
  }

  addUnder({ chassis, motion, outline, height }: Shape, groundY: number, carY: number): void {
    const { pitch, roll } = motion;
    const { halfWidth } = outline;
    const { elements } = chassis;
    const onSide = Math.abs(Math.sin(roll));
    const isUpright = Math.cos(roll) > UPRIGHT;
    const resting = isUpright ? 0 : halfWidth * onSide + height * Math.max(0, -Math.cos(roll));
    const middle = isUpright ? 0 : height / 2;
    if (isUpright) this.#turn.setFromRotationMatrix(chassis);
    else this.#turn.setFromEuler(this.#euler.set(0, Math.atan2(elements[8], elements[10]), 0));
    this.#at.set(elements[12] + elements[4] * middle, groundY + LIFT_M, elements[14] + elements[6] * middle);
    const across = isUpright ? 1 : Math.abs(Math.cos(roll)) + (onSide * height) / (2 * halfWidth);
    this.#scale.set(shadowHalfWidth * across, 1, shadowHalfLength * Math.cos(pitch));
    this.#matrix.compose(this.#at, this.#turn, this.#scale);
    this.#add(1 - Math.max(0, carY - groundY - resting) / FADE_HEIGHT_M);
  }

  addFar(chassis: THREE.Matrix4): void {
    const { elements } = chassis;
    this.#at.set(elements[12], elements[13] + LIFT_M, elements[14]);
    this.#matrix.copy(chassis).scale(this.#scale.set(shadowHalfWidth, 1, shadowHalfLength)).setPosition(this.#at);
    this.#add(elements[5]);
  }

  dispose(): void {
    super.dispose();
    this.mesh.material.dispose();
  }

  #add(strength: number): void {
    const slot = this.place(this.#matrix);
    if (slot !== undefined) this.#strengths.setX(slot, Math.max(0, strength));
  }
}
