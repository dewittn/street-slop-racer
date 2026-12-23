import * as THREE from "three";
import settings from "../../../../config/city-lights.json";
import type { Fullscreen } from "./fullscreen";
import { VIEW_POSITION } from "./occlusion";

const { mirror } = settings.rain;
const float = (value: number): string => value.toFixed(5);

const MIRROR = `
varying vec2 vUv;
uniform sampler2D exposed;
uniform vec3 skyward;
uniform vec3 overcast;
${VIEW_POSITION}

vec3 streetNormal( vec2 spot, vec3 here ) {
  vec2 gap = texel * 3.0;
  vec3 right = viewPosition( spot + vec2( gap.x, 0.0 ) ) - here;
  vec3 left = here - viewPosition( spot - vec2( gap.x, 0.0 ) );
  vec3 up = viewPosition( spot + vec2( 0.0, gap.y ) ) - here;
  vec3 down = here - viewPosition( spot - vec2( 0.0, gap.y ) );
  vec3 normal = normalize( cross( abs( right.z ) < abs( left.z ) ? right : left, abs( up.z ) < abs( down.z ) ? up : down ) );
  return dot( normal, skyward ) > 0.86 ? normal : skyward;
}

vec2 onScreen( vec3 at ) {
  return at.xy / ( - at.z * lens ) * 0.5 + 0.5;
}

float inside( vec2 seen ) {
  vec2 margin = min( seen, 1.0 - seen );
  return smoothstep( 0.0, 0.08, min( margin.x, margin.y ) );
}

vec2 closeIn( vec3 here, vec3 ray, float near, float far ) {
  for ( int i = 0; i < 4; i ++ ) {
    float middle = ( near + far ) * 0.5;
    vec3 at = here + ray * middle;
    if ( - at.z > viewDepth( onScreen( at ) ) ) far = middle;
    else near = middle;
  }
  return onScreen( here + ray * far );
}

vec3 seenAlong( vec3 here, vec3 ray ) {
  float spin = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
  float before = 0.0;
  float reach = ${float(mirror.firstM)} * ( 0.6 + 0.8 * spin );
  for ( int i = 0; i < ${mirror.steps}; i ++ ) {
    vec3 at = here + ray * reach;
    vec2 seen = onScreen( at );
    if ( at.z > - range.x || inside( seen ) <= 0.0 ) break;
    float behind = - at.z - viewDepth( seen );
    if ( behind > 0.0 && behind < ${float(mirror.thicknessM)} + reach * 0.3 ) {
      vec2 found = closeIn( here, ray, before, reach );
      return mix( overcast, textureLod( exposed, found, 0.0 ).rgb, inside( found ) );
    }
    before = reach;
    reach *= ${float(mirror.growth)};
  }
  vec2 sky = onScreen( ray );
  return ray.z < 0.0 ? mix( overcast, textureLod( exposed, clamp( sky, 0.0, 1.0 ), 0.0 ).rgb, inside( sky ) ) : overcast;
}

void main() {
  vec2 spot = vUv + texel * 0.25;
  if ( textureLod( exposed, spot, 0.0 ).a < 1.02 ) {
    gl_FragColor = vec4( 0.0 );
    return;
  }
  vec3 here = viewPosition( spot );
  vec3 normal = streetNormal( spot, here );
  vec3 look = normalize( here );
  float grazing = pow( 1.0 - max( dot( normal, - look ), 0.0 ), 5.0 );
  vec3 color = clamp( seenAlong( here, reflect( look, normal ) ), 0.0, ${float(mirror.brightest)} );
  gl_FragColor = vec4( color, min( mix( ${float(mirror.leastShare)}, 1.0, grazing ), ${float(mirror.mostShare)} ) );
}`;

const SMEAR = `
varying vec2 vUv;
uniform sampler2D source;
uniform vec2 stride;
void main() {
  vec4 middle = textureLod( source, vUv, 0.0 );
  vec4 total = vec4( 0.0 );
  float weights = 0.0;
  for ( int i = - TAPS; i <= TAPS; i ++ ) {
    float away = float( i ) / float( TAPS );
    vec4 other = textureLod( source, vUv + stride * away, 0.0 );
    float weight = exp( - away * away * 2.5 ) * step( 0.001, other.a );
    total += other * weight;
    weights += weight;
  }
  gl_FragColor = weights > 0.0 ? vec4( total.rgb / weights, middle.a > 0.0 ? middle.a : total.a / weights ) : vec4( 0.0 );
}`;

export const WET_STREET_INPUTS = "uniform sampler2D mirrored;";
export const WET_STREET_COLOR = `
  vec4 mirror = textureLod( mirrored, vUv, 0.0 );
  float shine = clamp( scene.a - 1.0, 0.0, 1.0 ) * mirror.a;
  color = mix( color, mirror.rgb, shine );`;

const createTarget = (): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });

export class WetStreets {
  readonly #screen: Fullscreen;
  readonly #targets = [createTarget(), createTarget()] as const;
  readonly #mirror: THREE.ShaderMaterial;
  readonly #smear: THREE.ShaderMaterial;

  constructor(screen: Fullscreen, exposed: THREE.WebGLRenderTarget, overcast: readonly number[]) {
    this.#screen = screen;
    this.#mirror = screen.material(MIRROR, {
      exposed: { value: exposed.texture },
      depthMap: { value: exposed.depthTexture },
      lens: { value: new THREE.Vector2() },
      range: { value: new THREE.Vector2() },
      texel: { value: new THREE.Vector2() },
      skyward: { value: new THREE.Vector3() },
      overcast: { value: new THREE.Color().fromArray(overcast) },
    });
    this.#smear = screen.material(SMEAR, { source: { value: null }, stride: { value: new THREE.Vector2() } }, { defines: { TAPS: mirror.taps } });
  }

  get texture(): THREE.Texture {
    return this.#targets[0].texture;
  }

  resize(width: number, height: number): void {
    for (const target of this.#targets) target.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
    this.#mirror.uniforms.texel.value.set(1 / width, 1 / height);
  }

  draw(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): void {
    const [settled, spare] = this.#targets;
    const { lens, range, skyward } = this.#mirror.uniforms;
    const height = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2);
    lens.value.set(height * camera.aspect, height);
    range.value.set(camera.near, camera.far);
    skyward.value.setFromMatrixColumn(camera.matrixWorldInverse, 1).normalize();
    this.#screen.draw(renderer, this.#mirror, settled);
    this.#blur(renderer, settled, spare, 0, mirror.smearTall);
    this.#blur(renderer, spare, settled, mirror.smearWide / camera.aspect, 0);
  }

  dispose(): void {
    for (const target of this.#targets) target.dispose();
  }

  #blur(renderer: THREE.WebGLRenderer, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget, x: number, y: number): void {
    this.#smear.uniforms.source.value = from.texture;
    this.#smear.uniforms.stride.value.set(x, y);
    this.#screen.draw(renderer, this.#smear, to);
  }
}
