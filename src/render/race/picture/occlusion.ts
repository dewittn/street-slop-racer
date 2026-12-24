import * as THREE from "three";
import look from "../../../../config/race-look.json";
import type { Fullscreen } from "./fullscreen";

const { occlusion } = look;

export const VIEW_POSITION = `
uniform sampler2D depthMap;
uniform vec2 lens;
uniform vec2 range;
uniform vec2 texel;
float viewDepth( vec2 spot ) {
  float depth = textureLod( depthMap, spot, 0.0 ).r;
  return range.x * range.y / ( range.y - depth * ( range.y - range.x ) );
}
vec3 viewPosition( vec2 wanted ) {
  vec2 spot = ( floor( wanted / texel ) + 0.5 ) * texel;
  float away = viewDepth( spot );
  return vec3( ( spot * 2.0 - 1.0 ) * lens * away, - away );
}`;

const SURVEY = `
varying vec2 vUv;
${VIEW_POSITION}
void main() {
  gl_FragColor = vec4( viewDepth( vUv + texel * 0.25 ), 0.0, 0.0, 1.0 );
}`;

const float = (value: number): string => value.toFixed(4);

function spiral(): string {
  const spots = Array.from({ length: occlusion.samples }, (_, i) => {
    const share = (i + 0.5) / occlusion.samples;
    const angle = share * occlusion.turns * Math.PI * 2;
    return `vec2( ${(Math.cos(angle) * share).toFixed(8)}, ${(Math.sin(angle) * share).toFixed(8)} )`;
  });
  return `const vec2 SPIRAL[ SAMPLES ] = vec2[ SAMPLES ]( ${spots.join(", ")} );`;
}

const GATHER = `
varying vec2 vUv;
uniform sampler2D distances;
#include <common>
${VIEW_POSITION}
${spiral()}

vec3 surfaceNormal( vec2 spot, vec3 here ) {
  vec3 right = viewPosition( spot + vec2( texel.x, 0.0 ) ) - here;
  vec3 left = here - viewPosition( spot - vec2( texel.x, 0.0 ) );
  vec3 up = viewPosition( spot + vec2( 0.0, texel.y ) ) - here;
  vec3 down = here - viewPosition( spot - vec2( 0.0, texel.y ) );
  vec3 across = abs( right.z ) < abs( left.z ) ? right : left;
  vec3 along = abs( up.z ) < abs( down.z ) ? up : down;
  return normalize( cross( across, along ) );
}

vec3 surveyedPosition( vec2 wanted ) {
  ivec2 size = textureSize( distances, 0 );
  vec2 cell = floor( wanted * vec2( size ) );
  float away = texelFetch( distances, clamp( ivec2( cell ), ivec2( 0 ), size - 1 ), 0 ).r;
  vec2 spot = ( cell + 0.5 ) / vec2( size ) + texel * 0.5;
  return vec3( ( spot * 2.0 - 1.0 ) * lens * away, - away );
}

void main() {
  vec2 spot = vUv + texel * 0.25;
  vec3 here = viewPosition( spot );
  float away = - here.z;
  if ( away > FADE_END ) {
    gl_FragColor = vec4( 1.0, away, 0.0, 1.0 );
    return;
  }
  vec3 normal = surfaceNormal( spot, here );
  float spin = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * PI2;
  mat2 turn = mat2( cos( spin ), sin( spin ), - sin( spin ), cos( spin ) );
  vec2 reach = min( RADIUS / ( away * lens.y * 2.0 ), MAX_REACH ) * vec2( lens.y / lens.x, 1.0 );
  float blocked = 0.0;
  for ( int i = 0; i < SAMPLES; i ++ ) {
    vec3 towards = surveyedPosition( spot + turn * SPIRAL[ i ] * reach ) - here;
    float distanceSquared = dot( towards, towards );
    float fade = max( 1.0 - distanceSquared / ( RADIUS * RADIUS ), 0.0 );
    float rise = dot( towards, normal ) * inversesqrt( distanceSquared + 1e-4 ) - BIAS;
    blocked += max( rise, 0.0 ) * fade;
  }
  float open = max( 1.0 - blocked * STRENGTH / float( SAMPLES ), 0.0 );
  open = mix( open, 1.0, smoothstep( FADE_START, FADE_END, away ) );
  gl_FragColor = vec4( open, away, 0.0, 1.0 );
}`;

const SMOOTH = `
varying vec2 vUv;
uniform sampler2D rough;
uniform vec2 stride;
void main() {
  vec2 middle = textureLod( rough, vUv, 0.0 ).rg;
  float total = middle.r;
  float weights = 1.0;
  for ( int i = - 3; i <= 3; i ++ ) {
    if ( i == 0 ) continue;
    vec2 other = textureLod( rough, vUv + stride * float( i ), 0.0 ).rg;
    float weight = max( 1.0 - abs( other.g - middle.g ) / ( 0.02 * middle.g + 0.05 ), 0.0 );
    total += other.r * weight;
    weights += weight;
  }
  gl_FragColor = vec4( total / weights, middle.g, 0.0, 1.0 );
}`;

function createTarget(): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false });
}

function createDistances(): THREE.WebGLRenderTarget {
  const exact = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
  return new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, format: THREE.RedFormat, depthBuffer: false, ...exact });
}

export class Occlusion {
  readonly #screen: Fullscreen;
  readonly #targets = [createTarget(), createTarget()] as const;
  readonly #distances = createDistances();
  readonly #survey: THREE.ShaderMaterial;
  readonly #gather: THREE.ShaderMaterial;
  readonly #smooth: THREE.ShaderMaterial;

  constructor(screen: Fullscreen, depthMap: THREE.Texture) {
    this.#screen = screen;
    const uniforms = {
      depthMap: { value: depthMap },
      lens: { value: new THREE.Vector2() },
      range: { value: new THREE.Vector2() },
      texel: { value: new THREE.Vector2() },
    };
    const defines = {
      SAMPLES: occlusion.samples,
      RADIUS: float(occlusion.radius),
      MAX_REACH: float(occlusion.maxReach),
      BIAS: float(occlusion.bias),
      STRENGTH: float(occlusion.strength),
      FADE_START: float(occlusion.fadeStart),
      FADE_END: float(occlusion.fadeEnd),
    };
    this.#survey = screen.material(SURVEY, uniforms);
    this.#gather = screen.material(GATHER, { ...uniforms, distances: { value: this.#distances.texture } }, { defines });
    this.#smooth = screen.material(SMOOTH, { rough: { value: null }, stride: { value: new THREE.Vector2() } });
  }

  get texture(): THREE.Texture {
    return this.#targets[0].texture;
  }

  resize(width: number, height: number): void {
    for (const target of [...this.#targets, this.#distances]) target.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
    this.#gather.uniforms.texel.value.set(1 / width, 1 / height);
  }

  draw(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): void {
    const [settled, spare] = this.#targets;
    const { lens, range } = this.#gather.uniforms;
    const height = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2);
    lens.value.set(height * camera.aspect, height);
    range.value.set(camera.near, camera.far);
    this.#screen.draw(renderer, this.#survey, this.#distances);
    this.#screen.draw(renderer, this.#gather, settled);
    this.#blur(renderer, settled, spare, 1 / settled.width, 0);
    this.#blur(renderer, spare, settled, 0, 1 / settled.height);
  }

  dispose(): void {
    for (const target of [...this.#targets, this.#distances]) target.dispose();
  }

  #blur(renderer: THREE.WebGLRenderer, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget, x: number, y: number): void {
    this.#smooth.uniforms.rough.value = from.texture;
    this.#smooth.uniforms.stride.value.set(x, y);
    this.#screen.draw(renderer, this.#smooth, to);
  }
}
