import * as THREE from "three";
import look from "../../../../config/race-look.json";
import tuning from "../../../../config/rush.json";
import type { Route } from "../../../course/types";
import type { Racer } from "../../../sim/types";
import type { Ground } from "../../../world/ground";
import { SEE_THROUGH_ORDER } from "../../draw-order";
import { blend } from "../easing";
import { VEIL } from "../veil";

const { segments, heightM, sunkM, opacity, brightness, pulseRate, response, seenWithinM } = tuning.look.ring;
const QUAD = [0, 1, 2, 2, 1, 3];
const HIDDEN_BELOW = 0.01;

const VERTEX = `
varying float vRise;
varying float vAround;
attribute vec2 place;
void main() {
  vRise = place.y;
  vAround = place.x;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

const FRAGMENT = `
varying float vRise;
varying float vAround;
uniform vec3 color;
uniform float strength;
uniform float time;
void main() {
  float fall = pow( 1.0 - vRise, 2.2 );
  float base = 1.0 - smoothstep( 0.0, 0.07, vRise );
  float sweep = 0.72 + 0.28 * sin( vAround * 50.265 - time * 5.0 );
  float rising = smoothstep( 0.86, 1.0, 1.0 - abs( fract( vRise - time * 0.7 ) - 0.5 ) * 2.0 ) * ( 1.0 - vRise );
  gl_FragColor = vec4( color, clamp( fall * sweep * 0.6 + base * 0.6 + rising * 0.3, 0.0, 1.0 ) * strength );
  #include <colorspace_fragment>
}`;

export class CornerRing {
  readonly group = new THREE.Group();
  readonly #route: Route;
  readonly #ground: Ground;
  readonly #mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  #target = 0;
  #strength = 0;
  #time = 0;

  constructor(route: Route, ground: Ground) {
    this.#route = route;
    this.#ground = ground;
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        color: { value: new THREE.Color(look.signs.colors.yellow).multiplyScalar(brightness) },
        strength: { value: 0 },
        time: { value: 0 },
      },
      ...VEIL,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.#mesh = new THREE.Mesh(ringGeometry(), material);
    this.#mesh.name = "corner-ring";
    this.#mesh.frustumCulled = false;
    this.#mesh.renderOrder = SEE_THROUGH_ORDER.cornerRing;
    this.group.add(this.#mesh);
  }

  update({ nextGate, finishTime, vehicle }: Racer, dt: number): void {
    this.#time += dt;
    if (nextGate !== this.#target) this.#surround(nextGate);
    const { x, z } = this.#route.gates[nextGate];
    const isSeen = finishTime === undefined && Math.hypot(vehicle.x - x, vehicle.z - z) < seenWithinM;
    this.#strength += ((isSeen ? 1 : 0) - this.#strength) * blend(response, dt);
    const { uniforms } = this.#mesh.material;
    uniforms.strength.value = this.#strength * opacity * (1 + 0.15 * Math.sin(this.#time * pulseRate));
    uniforms.time.value = this.#time;
    this.#mesh.visible = this.#strength > HIDDEN_BELOW;
  }

  dispose(): void {
    this.#mesh.geometry.dispose();
    this.#mesh.material.dispose();
  }

  #surround(index: number): void {
    const { x, z, corner, halfWidth } = this.#route.gates[index];
    const radius = corner?.reachM ?? halfWidth;
    const centreY = this.#ground.heightAt(x, z, this.#ground.terrain.at(x, z));
    const position = this.#mesh.geometry.getAttribute("position");
    for (let i = 0; i <= segments; i++) {
      const angle = (i / segments) * Math.PI * 2;
      const [px, pz] = [x + Math.cos(angle) * radius, z + Math.sin(angle) * radius];
      const y = this.#ground.heightAt(px, pz, centreY) - sunkM;
      position.setXYZ(i * 2, px, y, pz);
      position.setXYZ(i * 2 + 1, px, y + heightM, pz);
    }
    position.needsUpdate = true;
    this.#target = index;
    this.#strength = 0;
  }
}

function ringGeometry(): THREE.BufferGeometry {
  const count = (segments + 1) * 2;
  const places = new Float32Array(count * 2);
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    places.set([i / segments, 0, i / segments, 1], i * 4);
    if (i < segments) indices.push(...QUAD.map((corner) => i * 2 + corner));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute("place", new THREE.BufferAttribute(places, 2));
  geometry.setIndex(indices);
  return geometry;
}
