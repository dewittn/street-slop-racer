import * as THREE from "three";
import { SOLID_ORDER } from "../../draw-order";
import type { Mood } from "../../mood";
import { SCREEN_NOISE } from "../../shader-functions";
import { hazeColor, toSunDirection } from "./haze";
import { PAINTED_SKY, paintedUniforms } from "./painted-sky";
import { createSkyPhoto } from "./sky-photo";

const DOME_SEGMENTS = 48;
const ENVIRONMENT_FAR_M = 100;
const SUN_DISC = [0.99985, 0.99995];

const VERTEX = `
varying vec3 vDirection;
void main() {
  vDirection = position;
  vec4 clip = projectionMatrix * mat4( mat3( modelViewMatrix ) ) * vec4( position, 1.0 );
  gl_Position = clip.xyww;
}`;

const fragmentFor = ({ look, paintedSky }: Mood): string => `
varying vec3 vDirection;
uniform sampler2D photo;
uniform float hasPhoto;
uniform float turn;
uniform vec2 photoRange;
uniform vec3 tint;
uniform vec3 sunColor;
uniform vec3 sunDirection;
uniform float sunGlare;
uniform vec3 facadeColor;
uniform vec3 streetColor;
uniform vec2 roofline;
uniform vec2 hazeBand;
uniform float isEnvironment;
uniform float skyColorfulness;
uniform vec2 disc;
#include <common>
${hazeColor(look)}
${paintedSky ? PAINTED_SKY : ""}

${SCREEN_NOISE}

vec3 photographed( vec3 direction ) {
  vec2 spot = vec2( atan( direction.z, direction.x ) * RECIPROCAL_PI2 + turn, asin( clamp( direction.y, 0.0, 1.0 ) ) * RECIPROCAL_PI * 2.0 );
  spot.y = clamp( spot.y, 0.001, 0.999 );
  vec3 stored = textureLod( photo, spot, 0.0 ).rgb + ( screenNoise( gl_FragCoord.xy ) - 0.5 ) / 255.0;
  return photoRange.x * exp2( stored * log2( photoRange.y / photoRange.x ) ) * tint;
}

vec3 addStreets( vec3 above, vec3 direction ) {
  float around = atan( direction.x, direction.z );
  float roofs = 0.5 + 0.28 * sin( around * 5.0 + 1.0 ) + 0.22 * sin( around * 11.0 );
  float top = mix( roofline.x, roofline.y, roofs );
  float isSky = smoothstep( top - 0.02, top + 0.02, direction.y );
  float facing = 0.75 + 0.5 * max( 0.0, - dot( normalize( direction.xz + 1e-4 ), normalize( sunDirection.xz ) ) );
  vec3 result = mix( facadeColor * facing, above, isSky );
  return mix( streetColor, result, smoothstep( - 0.05, 0.01, direction.y ) );
}

void main() {
  vec3 direction = normalize( vDirection );
  vec3 haze = hazeColor( direction );
  vec3 color = hasPhoto > 0.5 ? photographed( direction ) : haze;
  ${paintedSky ? "color = paintedSky( direction, color );" : ""}
  color = mix( haze, color, smoothstep( hazeBand.x, hazeBand.y, direction.y ) );
  if ( isEnvironment > 0.5 ) color = addStreets( mix( vec3( luminance( color ) ), color, skyColorfulness ), direction );
  else color += sunColor * sunGlare * smoothstep( disc.x, disc.y, dot( direction, sunDirection ) );
  gl_FragColor = vec4( color, 1.0 );
}`;

function turnTowardsSun(sunAt: number, { x, z }: THREE.Vector3): number {
  return sunAt - Math.atan2(z, x) / (Math.PI * 2);
}

export class Sky {
  readonly dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  readonly #look: Mood["look"]["sky"];
  #photo?: THREE.Texture;
  #environment?: THREE.WebGLRenderTarget;

  constructor(mood: Mood) {
    const { sky, sun } = mood.look;
    const sunDirection = toSunDirection(sun);
    this.#look = sky;
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: fragmentFor(mood),
      uniforms: {
        photo: { value: null },
        hasPhoto: { value: 0 },
        turn: { value: turnTowardsSun(sky.photo.sunAt, sunDirection) },
        photoRange: { value: new THREE.Vector2().fromArray(sky.photo.range) },
        tint: { value: new THREE.Vector3().fromArray(sky.photo.tint) },
        sunColor: { value: new THREE.Color(sun.color) },
        sunDirection: { value: sunDirection },
        sunGlare: { value: sky.sunGlare },
        facadeColor: { value: new THREE.Vector3().fromArray(sky.surroundings.facades) },
        streetColor: { value: new THREE.Vector3().fromArray(sky.surroundings.street) },
        roofline: { value: new THREE.Vector2().fromArray(sky.surroundings.roofline) },
        hazeBand: { value: new THREE.Vector2().fromArray(sky.hazeBand) },
        skyColorfulness: { value: sky.environmentColorfulness },
        isEnvironment: { value: 0 },
        disc: { value: new THREE.Vector2().fromArray(mood.paintedSky?.disc ?? SUN_DISC) },
        ...(mood.paintedSky && paintedUniforms(mood.paintedSky)),
      },
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, DOME_SEGMENTS, DOME_SEGMENTS / 2), material);
    this.dome.name = "sky";
    this.dome.frustumCulled = false;
    this.dome.renderOrder = SOLID_ORDER.sky;
  }

  light(scene: THREE.Scene, renderer: THREE.WebGLRenderer): void {
    if (this.#photo && this.#environment) return;
    const photo = createSkyPhoto();
    if (this.#environment && !photo) return;
    const { uniforms } = this.dome.material;
    this.#photo = photo;
    uniforms.photo.value = photo ?? null;
    uniforms.hasPhoto.value = photo ? 1 : 0;
    this.#environment?.dispose();
    this.#environment = this.#bake(renderer);
    scene.environment = this.#environment.texture;
    scene.environmentIntensity = this.#look.environmentIntensity;
    scene.add(this.dome);
  }

  dispose(): void {
    this.#environment?.dispose();
    this.#photo?.dispose();
    this.dome.geometry.dispose();
    this.dome.material.dispose();
  }

  #bake(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
    const { isEnvironment } = this.dome.material.uniforms;
    const generator = new THREE.PMREMGenerator(renderer);
    const stage = new THREE.Scene();
    stage.add(this.dome);
    isEnvironment.value = 1;
    const target = generator.fromScene(stage, 0, 0.1, ENVIRONMENT_FAR_M, { size: this.#look.environmentSize });
    isEnvironment.value = 0;
    generator.dispose();
    stage.remove(this.dome);
    return target;
  }
}
