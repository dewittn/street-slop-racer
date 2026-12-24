import * as THREE from "three";
import look from "../../../../config/race-look.json";
import { SEE_THROUGH_ORDER } from "../../draw-order";
import { blend } from "../easing";
import { prefersCalm } from "../prefers-calm";

const VERTEX = `
varying vec2 vPlace;
void main() {
  vPlace = position.xy;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}`;

const FRAGMENT = `
varying vec2 vPlace;
uniform float strength;
uniform float time;
uniform float aspect;
uniform vec3 tint;
float hash( float n ) { return fract( sin( n * 91.17 ) * 43758.5453 ); }
void main() {
  vec2 place = vec2( vPlace.x * aspect, vPlace.y + 0.12 );
  float radius = length( place );
  float sector = ( atan( place.y, place.x ) / 6.2831853 + 0.5 ) * 150.0;
  float id = floor( sector );
  float seed = hash( id );
  float thin = 1.0 - abs( fract( sector ) * 2.0 - 1.0 );
  float travel = fract( seed * 7.0 - time * ( 1.3 + seed * 1.6 ) + radius * 0.35 );
  float dash = smoothstep( 0.0, 0.12, travel ) * ( 1.0 - smoothstep( 0.14, 0.5, travel ) );
  float rim = smoothstep( 0.75, 1.7, radius );
  float line = step( 0.62, seed ) * pow( thin, 1.6 ) * dash * rim;
  gl_FragColor = vec4( tint, line * strength );
}`;

export class SpeedLines {
  readonly group = new THREE.Group();
  readonly #mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly #prefersCalm = prefersCalm();
  #amount = 0;

  constructor() {
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { strength: { value: 0 }, time: { value: 0 }, aspect: { value: 1 }, tint: { value: new THREE.Color(look.speedLines.color) } },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.#mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    this.#mesh.name = "speed-lines";
    this.#mesh.frustumCulled = false;
    this.#mesh.renderOrder = SEE_THROUGH_ORDER.speedLines;
    this.#mesh.visible = false;
    this.group.add(this.#mesh);
  }

  update(isBoosting: boolean, aspect: number, dt: number): void {
    this.#amount += ((isBoosting && !this.#prefersCalm ? 1 : 0) - this.#amount) * blend(look.speedLines.response, dt);
    const { uniforms } = this.#mesh.material;
    uniforms.strength.value = this.#amount * look.speedLines.opacity;
    uniforms.time.value += dt;
    uniforms.aspect.value = aspect;
    this.#mesh.visible = this.#amount > 0.02;
  }

  dispose(): void {
    this.#mesh.geometry.dispose();
    this.#mesh.material.dispose();
  }
}
