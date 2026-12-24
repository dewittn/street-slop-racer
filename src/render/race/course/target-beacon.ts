import * as THREE from "three";
import look from "../../../../config/race-look.json";
import type { Route } from "../../../course/types";
import type { Racer } from "../../../sim/types";
import { SEE_THROUGH_ORDER } from "../../draw-order";
import { blend, clamp } from "../easing";
import { VEIL } from "../veil";
import type { RouteProfile } from "./route-profile";

const { beacon: tuning, signs } = look;
const HIDDEN_BELOW = 0.004;
const NO_TARGET = -1;

const VERTEX = `
varying float vAcross;
varying float vRise;
uniform float height;
uniform float halfWidth;
uniform float halfWidthPerMetre;
void main() {
  vec3 foot = modelMatrix[ 3 ].xyz;
  vec2 toCamera = cameraPosition.xz - foot.xz;
  float away = max( length( toCamera ), 0.001 );
  vec2 side = vec2( toCamera.y, - toCamera.x ) / away;
  float reach = max( halfWidth, away * halfWidthPerMetre );
  vAcross = position.x;
  vRise = position.y * height;
  vec3 place = foot + vec3( side.x * reach * position.x, vRise, side.y * reach * position.x );
  gl_Position = projectionMatrix * viewMatrix * vec4( place, 1.0 );
}`;

const FRAGMENT = `
varying float vAcross;
varying float vRise;
uniform vec3 color;
uniform float opacity;
uniform float height;
uniform float clearBelow;
uniform float solidAbove;
void main() {
  float inwards = 1.0 - abs( vAcross );
  float body = inwards * inwards * ( 3.0 - 2.0 * inwards );
  float foot = smoothstep( clearBelow, solidAbove, vRise );
  float top = 1.0 - smoothstep( 0.45, 1.0, vRise / height );
  gl_FragColor = vec4( color, body * foot * top * opacity );
  #include <colorspace_fragment>
}`;

export function isBeaconLit({ isOpen }: Route, { finishTime, courseAlert }: Racer): boolean {
  return finishTime === undefined && (isOpen || courseAlert === "missed-gate");
}

export class TargetBeacon {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  readonly #route: Route;
  readonly #profile: RouteProfile;
  readonly #checkpointColor = new THREE.Color(signs.colors.yellow).multiplyScalar(tuning.brightness);
  readonly #finishColor = new THREE.Color(signs.colors.green).multiplyScalar(tuning.brightness);
  #target = NO_TARGET;
  #strength = 0;

  constructor(profile: RouteProfile) {
    this.#profile = profile;
    this.#route = profile.route;
    const { height, halfWidth, halfWidthPerMetre, clearBelow, solidAbove } = tuning;
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        color: { value: new THREE.Color() },
        opacity: { value: 0 },
        height: { value: height },
        halfWidth: { value: halfWidth },
        halfWidthPerMetre: { value: halfWidthPerMetre },
        clearBelow: { value: clearBelow },
        solidAbove: { value: solidAbove },
      },
      ...VEIL,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0), material);
    this.mesh.name = "target-beacon";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = SEE_THROUGH_ORDER.targetBeacon;
  }

  update(racer: Racer, dt: number): void {
    const { nextGate, vehicle } = racer;
    if (nextGate !== this.#target) this.#moveTo(nextGate);
    const goal = isBeaconLit(this.#route, racer) ? 1 : 0;
    this.#strength += (goal - this.#strength) * blend(tuning.response, dt);
    const { x, z } = this.mesh.position;
    const away = Math.hypot(vehicle.x - x, vehicle.z - z);
    const distanceShare = clamp((away - tuning.hiddenWithin) / (tuning.fullBeyond - tuning.hiddenWithin), 0, 1);
    const opacity = tuning.opacity * this.#strength * distanceShare;
    this.mesh.material.uniforms.opacity.value = opacity;
    this.mesh.visible = opacity > HIDDEN_BELOW;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  #moveTo(index: number): void {
    const gate = this.#route.gates[index];
    this.#target = index;
    this.#strength = 0;
    this.mesh.position.set(gate.x, this.#profile.heightAt(gate.s), gate.z);
    this.mesh.material.uniforms.color.value.copy(gate.kind === "finish" ? this.#finishColor : this.#checkpointColor);
  }
}
