import * as THREE from "three";
import type { RaceLook } from "../../mood";
import { SCREEN_NOISE, SOUND_COLOR } from "../../shader-functions";
import { Bloom } from "./bloom";
import { DepthView } from "./depth-view";
import { Fullscreen } from "./fullscreen";
import { Occlusion } from "./occlusion";
import { WET_STREET_COLOR, WET_STREET_INPUTS, WetStreets } from "./wet-streets";

const DEVELOP = `
varying vec2 vUv;
uniform sampler2D exposed;
uniform sampler2D glow;
uniform sampler2D shade;
uniform vec2 shadeTexel;
uniform float glowShare;
uniform vec2 sunlit;
uniform float punch;
uniform float trueHue;
uniform float saturation;
uniform float vignette;
uniform vec3 balance;
#ifdef WET
${WET_STREET_INPUTS}
#endif
#include <common>
#include <tonemapping_pars_fragment>
${SOUND_COLOR}
${SCREEN_NOISE}

float openness() {
  vec2 corner = shadeTexel * 0.5;
  vec2 a = textureLod( shade, vUv + corner * vec2( - 1.0, - 1.0 ), 0.0 ).rg;
  vec2 b = textureLod( shade, vUv + corner * vec2( 1.0, - 1.0 ), 0.0 ).rg;
  vec2 c = textureLod( shade, vUv + corner * vec2( - 1.0, 1.0 ), 0.0 ).rg;
  vec2 d = textureLod( shade, vUv + corner * vec2( 1.0, 1.0 ), 0.0 ).rg;
  return ( a.r + b.r + c.r + d.r ) * 0.25;
}

vec3 filmed( vec3 color ) {
  vec3 mapped = pow( AgXToneMapping( color ), vec3( punch ) );
  float level = luminance( mapped );
  vec3 pure = color * level / max( luminance( color ), 1e-4 );
  float excess = max( pure.r, max( pure.g, pure.b ) ) - level;
  pure = mix( vec3( level ), pure, min( 1.0, ( 1.0 - level ) / max( excess, 1e-4 ) ) );
  return max( mix( mapped, pure, trueHue ), 0.0 );
}

void main() {
  vec4 scene = textureLod( exposed, vUv, 0.0 );
  vec3 halo = textureLod( glow, vUv, 0.0 ).rgb;
  vec3 color = isSound( scene.rgb ) ? max( scene.rgb, 0.0 ) : halo;
  float inSun = smoothstep( sunlit.x, sunlit.y, luminance( color ) );
  float open = mix( openness(), 1.0, inSun * 0.6 );
  color *= mix( 1.0, open, clamp( scene.a, 0.0, 1.0 ) );
  #ifdef WET
${WET_STREET_COLOR}
  #endif
  color = mix( color, halo, glowShare );
  vec2 fromMiddle = vUv - 0.5;
  color *= balance * ( 1.0 - vignette * dot( fromMiddle, fromMiddle ) * 2.0 );
  color = filmed( color );
  gl_FragColor = vec4( color, 1.0 );
  #include <colorspace_fragment>
  vec3 graded = clamp( gl_FragColor.rgb, 0.0, 1.0 );
  graded = mix( vec3( luminance( graded ) ), graded, saturation );
  float grain = screenNoise( gl_FragCoord.xy ) - 0.5;
  gl_FragColor.rgb = graded + grain / 255.0;
}`;

export class Picture {
  readonly #screen = new Fullscreen();
  readonly #exposed: THREE.WebGLRenderTarget;
  readonly #view: DepthView;
  readonly #occlusion: Occlusion;
  readonly #bloom: Bloom;
  readonly #wetStreets?: WetStreets;
  readonly #develop: THREE.ShaderMaterial;

  constructor({ renderer, grade, bloom, occlusion, haze }: RaceLook, isWet: boolean) {
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType);
    this.#exposed = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: renderer.samples, depthTexture });
    this.#view = new DepthView(depthTexture);
    this.#occlusion = new Occlusion(this.#screen, this.#view);
    this.#bloom = new Bloom(this.#screen, bloom);
    if (isWet) this.#wetStreets = new WetStreets(this.#screen, this.#view, this.#exposed.texture, haze.color);
    const uniforms = {
      mirrored: { value: this.#wetStreets?.texture ?? null },
      exposed: { value: this.#exposed.texture },
      glow: { value: this.#bloom.texture },
      shade: { value: this.#occlusion.texture },
      shadeTexel: { value: new THREE.Vector2() },
      toneMappingExposure: { value: renderer.exposure },
      glowShare: { value: bloom.share },
      sunlit: { value: new THREE.Vector2().fromArray(occlusion.sunlit) },
      punch: { value: grade.punch },
      trueHue: { value: grade.trueHue },
      saturation: { value: grade.saturation },
      vignette: { value: grade.vignette },
      balance: { value: new THREE.Vector3().fromArray(grade.balance) },
    };
    this.#develop = this.#screen.material(DEVELOP, uniforms, { defines: isWet ? { WET: 1 } : {} });
  }

  resize(width: number, height: number): void {
    this.#exposed.setSize(width, height);
    this.#view.resize(width, height);
    this.#occlusion.resize(width, height);
    this.#wetStreets?.resize(width, height);
    this.#bloom.resize(width, height);
    this.#develop.uniforms.shadeTexel.value.set(2 / width, 2 / height);
  }

  prepare(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    renderer.setRenderTarget(this.#exposed);
    renderer.compile(scene, camera);
  }

  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    renderer.setRenderTarget(this.#exposed);
    renderer.render(scene, camera);
    renderer.getContext().flush();
    this.#view.aim(camera);
    this.#occlusion.draw(renderer);
    this.#wetStreets?.draw(renderer, camera);
    this.#bloom.draw(renderer, this.#exposed);
    this.#screen.draw(renderer, this.#develop, null);
  }

  dispose(): void {
    this.#occlusion.dispose();
    this.#wetStreets?.dispose();
    this.#bloom.dispose();
    this.#exposed.depthTexture?.dispose();
    this.#exposed.dispose();
    this.#screen.dispose();
  }
}
