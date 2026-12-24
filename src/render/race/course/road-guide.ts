import * as THREE from "three";
import look from "../../../../config/race-look.json";
import type { Racer } from "../../../sim/types";
import { SEE_THROUGH_ORDER } from "../../draw-order";
import { VEIL } from "../veil";
import type { RouteProfile } from "./route-profile";

const { roadGuide: tuning } = look;
const COLUMNS = [-1, -0.5, 0, 0.5, 1];
const VERTICES = COLUMNS.length * 2;

const VERTEX = `
attribute float along;
varying float vAhead;
varying float vAlong;
uniform float playerS;
#include <common>
#include <fog_pars_vertex>
void main() {
  vAhead = along - playerS;
  vAlong = along;
  vec4 mvPosition = viewMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = `
varying float vAhead;
varying float vAlong;
uniform vec3 color;
uniform float opacity;
uniform float reach;
uniform float time;
#include <common>
#include <fog_pars_fragment>
void main() {
  float near = smoothstep( 5.0, 16.0, vAhead );
  float far = 1.0 - smoothstep( reach * 0.55, reach, vAhead );
  float wave = 0.55 + 0.45 * pow( 0.5 + 0.5 * sin( vAlong * 0.16 - time * 7.0 ), 3.0 );
  gl_FragColor = vec4( color, opacity * near * far * wave );
  #include <colorspace_fragment>
}`;

export class RoadGuide {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly #profile: RouteProfile;
  readonly #positions: THREE.BufferAttribute;
  readonly #alongs: THREE.BufferAttribute;
  readonly #slots: Int32Array;

  constructor(profile: RouteProfile) {
    this.#profile = profile;
    const count = Math.ceil(tuning.reach / tuning.spacing) + 1;
    this.#slots = new Int32Array(count).fill(-1);
    const geometry = new THREE.BufferGeometry();
    this.#positions = new THREE.BufferAttribute(new Float32Array(count * VERTICES * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.#alongs = new THREE.BufferAttribute(new Float32Array(count * VERTICES).fill(-1e6), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute("position", this.#positions);
    geometry.setAttribute("along", this.#alongs);
    geometry.setIndex(chevronIndices(count));
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        color: { value: new THREE.Color(tuning.color) },
        opacity: { value: tuning.opacity },
        reach: { value: tuning.reach },
        playerS: { value: 0 },
        time: { value: 0 },
      },
      ...VEIL,
      fog: true,
      side: THREE.DoubleSide,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = "road-guide";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = SEE_THROUGH_ORDER.roadGuide;
  }

  update(player: Racer, dt: number): void {
    const { route } = this.#profile;
    const playerS = route.startS + player.travelled;
    const { uniforms } = this.mesh.material;
    uniforms.playerS.value = playerS;
    uniforms.time.value += dt;
    this.mesh.visible = player.finishTime === undefined;
    const count = this.#slots.length;
    const first = Math.ceil(playerS / tuning.spacing);
    const last = Math.floor((route.startS + route.raceLength) / tuning.spacing);
    for (let step = first; step < first + count; step++) {
      const slot = ((step % count) + count) % count;
      if (this.#slots[slot] === step) continue;
      this.#slots[slot] = step;
      this.#lay(slot, step * tuning.spacing, step <= last);
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  #lay(slot: number, s: number, isOnCourse: boolean): void {
    COLUMNS.forEach((across, column) => {
      const tip = s + (1 - Math.abs(across)) * tuning.point;
      this.#place(slot * VERTICES + column, tip, across * tuning.halfWidth, isOnCourse);
      this.#place(slot * VERTICES + COLUMNS.length + column, tip - tuning.stroke, across * tuning.halfWidth, isOnCourse);
    });
    this.#positions.needsUpdate = true;
    this.#alongs.needsUpdate = true;
  }

  #place(index: number, s: number, across: number, isOnCourse: boolean): void {
    const { x, y, z } = this.#profile.groundBeside(s, across);
    this.#positions.setXYZ(index, x, y + tuning.lift, z);
    this.#alongs.setX(index, isOnCourse ? s : -1e6);
  }
}

function chevronIndices(count: number): number[] {
  const indices: number[] = [];
  for (let slot = 0; slot < count; slot++) {
    for (let column = 0; column < COLUMNS.length - 1; column++) {
      const front = slot * VERTICES + column;
      const back = front + COLUMNS.length;
      indices.push(front, front + 1, back, back, front + 1, back + 1);
    }
  }
  return indices;
}
