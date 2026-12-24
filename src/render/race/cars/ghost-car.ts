import * as THREE from "three";
import bodies from "../../../../config/car-bodies.json";
import settings from "../../../../config/ghost.json";
import { SEE_THROUGH_ORDER } from "../../draw-order";
import type { GhostPose } from "../../../ghost/ghost-run";
import { findCar } from "../../../sim/cars";
import type { VehicleState } from "../../../sim/types";
import { bodySpecFor } from "../car-shape/body-spec";
import { buildCarModel } from "../car-shape/car-geometry";
import { buildWheelGeometry } from "../car-shape/wheel-geometry";
import { blend, clamp } from "../easing";
import { VEIL } from "../veil";
import { CarRig, type CarSample } from "./car-rig";

type Range = { hiddenWithin: number; fullBeyond: number };

const { look } = settings;
const WHEELS = [0, 1, 2, 3];
const HIDDEN_BELOW = 0.01;
const FASTEST = 200;

const VERTEX = `
varying vec3 vNormalInView;
varying vec3 vToEye;
#include <common>
#include <fog_pars_vertex>
void main() {
  vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
  vNormalInView = normalMatrix * normal;
  vToEye = - mvPosition.xyz;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = `
varying vec3 vNormalInView;
varying vec3 vToEye;
uniform vec3 color;
uniform float strength;
uniform float clearShare;
uniform float edgeShare;
uniform float edgeFocus;
#include <common>
#include <fog_pars_fragment>
void main() {
  float facing = clamp( abs( dot( normalize( vNormalInView ), normalize( vToEye ) ) ), 0.0, 1.0 );
  float edge = pow( 1.0 - facing, edgeFocus );
  gl_FragColor = vec4( color * ( 0.6 + edge ), ( clearShare + edgeShare * edge ) * strength );
  #include <fog_fragment>
}`;

export class GhostCar {
  readonly group = new THREE.Group();
  readonly #rig: CarRig;
  readonly #material: THREE.ShaderMaterial;
  readonly #body: THREE.Mesh;
  readonly #wheels: THREE.Mesh[];
  readonly #sample: CarSample = {
    x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0, speed: 0, vy: 0, steer: 0, isGrounded: true, isBraking: false, size: 1, isTumbling: false,
  };
  #presence = 0;

  constructor(carId: string) {
    const { paint } = findCar(carId);
    const spec = bodySpecFor(carId);
    this.#rig = new CarRig(spec, paint, 0);
    const color = new THREE.Color(look.color).lerp(new THREE.Color(paint), look.paintShare).multiplyScalar(look.brightness);
    this.#material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        color: { value: color },
        strength: { value: 0 },
        clearShare: { value: look.clear },
        edgeShare: { value: look.edge },
        edgeFocus: { value: look.edgeFocus },
      },
      ...VEIL,
      fog: true,
    });
    const { body, parts } = buildCarModel(spec, bodies.sliceM.traffic);
    for (const { geometry } of parts.values()) geometry.dispose();
    const wheel = buildWheelGeometry(spec.wheel.style);
    this.#body = this.#part(body);
    this.#wheels = WHEELS.map(() => this.#part(wheel));
  }

  update(pose: GhostPose | undefined, player: VehicleState, eye: THREE.Vector3, dt: number): void {
    this.#presence += ((pose ? 1 : 0) - this.#presence) * blend(1 / look.fadeSeconds, dt);
    if (pose) this.#follow(pose, dt);
    const { x, y, z } = this.#sample;
    const fromPlayer = Math.hypot(x - player.x, y - player.y, z - player.z);
    const fromEye = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
    const strength = this.#presence * shareOf(fromPlayer, look.nearCar) * shareOf(fromEye, look.nearCamera);
    this.group.visible = strength > HIDDEN_BELOW;
    this.#material.uniforms.strength.value = strength;
  }

  dispose(): void {
    this.#body.geometry.dispose();
    this.#wheels[0].geometry.dispose();
    this.#material.dispose();
  }

  #follow(pose: GhostPose, dt: number): void {
    const sample = this.#sample;
    if (dt > 0) sample.speed = Math.min(FASTEST, Math.hypot(pose.x - sample.x, pose.z - sample.z) / dt);
    Object.assign(sample, pose);
    this.#rig.update(sample, dt);
    this.#body.matrixWorld.copy(this.#rig.body);
    this.#wheels.forEach((wheel, i) => this.#rig.placeWheel(i, wheel.matrixWorld));
  }

  #part(geometry: THREE.BufferGeometry): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, this.#material);
    mesh.matrixAutoUpdate = false;
    mesh.matrixWorldAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = SEE_THROUGH_ORDER.ghost;
    this.group.add(mesh);
    return mesh;
  }
}

function shareOf(distance: number, { hiddenWithin, fullBeyond }: Range): number {
  return clamp((distance - hiddenWithin) / (fullBeyond - hiddenWithin), 0, 1);
}
