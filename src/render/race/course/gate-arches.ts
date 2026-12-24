import * as THREE from "three";
import look from "../../../../config/race-look.json";
import type { Gate, Route } from "../../../course/types";
import type { Racer } from "../../../sim/types";
import { SEE_THROUGH_ORDER } from "../../draw-order";
import { blend } from "../easing";
import { VEIL } from "../veil";
import { archPath, boxArchGeometry, type ArchPoint } from "./arch-geometry";
import type { RouteProfile } from "./route-profile";

type GateView = { group: THREE.Group; material: THREE.ShaderMaterial; glow: number; next: number; geometries: THREE.BufferGeometry[] };

const { gates: tuning } = look;
const HIDDEN_BELOW = 0.012;

const VERTEX = `
varying vec2 vUv;
varying float vHeight;
#include <common>
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vHeight = position.y;
  vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = `
varying vec2 vUv;
varying float vHeight;
uniform vec3 nextColor;
uniform vec3 laterColor;
uniform float glow;
uniform float next;
uniform float time;
#include <common>
#include <fog_pars_fragment>
void main() {
  vec3 color = mix( laterColor, nextColor, next );
  float isTube = step( vUv.x, -1.0 );
  float inwards = clamp( vUv.y, 0.0, 1.0 );
  float veil = pow( 1.0 - inwards, 2.6 ) * 0.5;
  float ripple = 0.75 + 0.25 * sin( vUv.x * 1.3 - time * 5.0 );
  float drop = fract( vHeight * 0.32 + time * 0.55 );
  float fall = smoothstep( 0.0, 0.1, drop ) * ( 1.0 - smoothstep( 0.1, 0.42, drop ) );
  float curtain = veil * ripple + fall * 0.07 * next * ( 1.0 - inwards * 0.6 );
  float alpha = mix( curtain, 0.95, isTube ) * glow;
  color = mix( color, vec3( 1.0 ), isTube * 0.18 * next );
  float fogged = 0.0;
  #ifdef USE_FOG
    fogged = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  gl_FragColor = vec4( color, alpha * ( 1.0 - fogged ) );
  #include <colorspace_fragment>
}`;

export class GateArches {
  readonly group = new THREE.Group();
  readonly #views: GateView[];
  readonly #route: Route;
  #time = 0;

  constructor(profile: RouteProfile) {
    this.#route = profile.route;
    this.#views = profile.route.gates.map((gate) => createView(gate, profile));
    for (const view of this.#views) this.group.add(view.group);
  }

  update(player: Racer, dt: number): void {
    this.#time += dt;
    const response = blend(tuning.response, dt);
    this.#views.forEach((view, index) => {
      const goal = this.#glowFor(index, player);
      const rate = goal < view.glow ? blend(tuning.fadeResponse, dt) : response;
      view.glow += (goal - view.glow) * rate;
      view.next += ((index === player.nextGate ? 1 : 0) - view.next) * response;
      view.group.visible = view.glow > HIDDEN_BELOW;
      const { uniforms } = view.material;
      uniforms.glow.value = view.glow * (1 + 0.12 * view.next * Math.sin(this.#time * tuning.pulseRate));
      uniforms.next.value = view.next;
      uniforms.time.value = this.#time;
    });
  }

  dispose(): void {
    for (const { material, geometries } of this.#views) {
      material.dispose();
      for (const geometry of geometries) geometry.dispose();
    }
  }

  #glowFor(index: number, { nextGate, finishTime, lap }: Racer): number {
    if (finishTime !== undefined) return 0;
    if (index === nextGate) return tuning.nextGlow;
    const ahead = index - nextGate;
    if (ahead > 0 && ahead <= tuning.shownAhead) return tuning.laterGlow / ahead;
    const { isCircuit, laps, gates } = this.#route;
    const isLastLap = lap >= laps;
    if (!isCircuit || isLastLap || ahead >= 0) return 0;
    const aheadNextLap = ahead + gates.length - 1;
    return aheadNextLap > 0 && aheadNextLap <= tuning.shownAhead ? tuning.laterGlow / aheadNextLap : 0;
  }
}

function createView(gate: Gate, profile: RouteProfile): GateView {
  const isLine = gate.kind !== "checkpoint";
  const roadY = profile.heightAt(gate.s);
  const inset = isLine ? tuning.lineInset : 0;
  const halfWidth = gate.halfWidth - inset;
  const left = profile.groundBeside(gate.s, -halfWidth);
  const right = profile.groundBeside(gate.s, halfWidth);
  const height = tuning.height - inset;
  const path = archPath({ halfWidth, height, corner: tuning.corner, leftY: left.y - roadY - 0.1, rightY: right.y - roadY - 0.1 });
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      nextColor: { value: new THREE.Color(tuning.nextColor) },
      laterColor: { value: new THREE.Color(tuning.laterColor) },
      glow: { value: 0 },
      next: { value: 0 },
      time: { value: 0 },
    },
    ...VEIL,
    fog: true,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const tube = markAsTube(boxArchGeometry(path, tuning.tube, tuning.tube));
  const curtain = curtainGeometry(path);
  const group = new THREE.Group();
  group.position.set(gate.x, roadY, gate.z);
  group.rotation.y = -Math.atan2(gate.dirX, -gate.dirZ);
  for (const [name, geometry] of [["gate-curtain", curtain], ["gate-tube", tube]] as const) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.renderOrder = SEE_THROUGH_ORDER.gateArches;
    group.add(mesh);
  }
  return { group, material, glow: 0, next: 0, geometries: [curtain, tube] };
}

function markAsTube(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setX(i, -2);
  return geometry;
}

function curtainGeometry(path: readonly ArchPoint[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  path.forEach(({ x, y, inX, inY, along }, i) => {
    positions.push(x, y, 0, x + inX * tuning.veilReach, y + inY * tuning.veilReach, 0);
    uvs.push(along, 0, along, 1);
    if (i > 0) indices.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}
