import * as THREE from "three";
import type { RaceLook } from "../../mood";
import { SOUND_COLOR } from "../../shader-functions";
import type { Fullscreen } from "./fullscreen";

const SHRINK = `
varying vec2 vUv;
uniform sampler2D source;
uniform vec2 texel;
uniform float isFirst;
${SOUND_COLOR}
vec4 weigh( vec2 offset ) {
  vec3 color = textureLod( source, vUv + offset * texel, 0.0 ).rgb;
  if ( ! isSound( color ) ) return vec4( 0.0 );
  color = max( color, 0.0 );
  float bright = max( color.r, max( color.g, color.b ) );
  return vec4( color, 1.0 ) / ( 1.0 + bright * isFirst );
}
void main() {
  vec4 total = weigh( vec2( 0.0 ) ) * 2.0;
  total += weigh( vec2( - 1.0, - 1.0 ) ) + weigh( vec2( 1.0, - 1.0 ) ) + weigh( vec2( - 1.0, 1.0 ) ) + weigh( vec2( 1.0, 1.0 ) );
  total += ( weigh( vec2( - 2.0, 0.0 ) ) + weigh( vec2( 2.0, 0.0 ) ) + weigh( vec2( 0.0, - 2.0 ) ) + weigh( vec2( 0.0, 2.0 ) ) ) * 0.5;
  gl_FragColor = vec4( total.rgb / max( total.a, 1e-4 ), 1.0 );
}`;

const GROW = `
varying vec2 vUv;
uniform sampler2D source;
uniform vec2 texel;
uniform float share;
void main() {
  vec3 total = textureLod( source, vUv, 0.0 ).rgb * 4.0;
  for ( int i = - 1; i <= 1; i += 2 ) {
    total += textureLod( source, vUv + vec2( float( i ), 0.0 ) * texel, 0.0 ).rgb * 2.0;
    total += textureLod( source, vUv + vec2( 0.0, float( i ) ) * texel, 0.0 ).rgb * 2.0;
    total += textureLod( source, vUv + vec2( float( i ), 1.0 ) * texel, 0.0 ).rgb;
    total += textureLod( source, vUv + vec2( float( i ), - 1.0 ) * texel, 0.0 ).rgb;
  }
  gl_FragColor = vec4( total / 16.0, share );
}`;

export class Bloom {
  readonly #screen: Fullscreen;
  readonly #levels: THREE.WebGLRenderTarget[];
  readonly #shrink: THREE.ShaderMaterial;
  readonly #grow: THREE.ShaderMaterial;

  constructor(screen: Fullscreen, { levels, spread }: RaceLook["bloom"]) {
    this.#screen = screen;
    this.#levels = Array.from(
      { length: levels },
      () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }),
    );
    const uniforms = () => ({ source: { value: null }, texel: { value: new THREE.Vector2() } });
    this.#shrink = screen.material(SHRINK, { ...uniforms(), isFirst: { value: 0 } });
    this.#grow = screen.material(GROW, { ...uniforms(), share: { value: spread } }, { transparent: true });
  }

  get texture(): THREE.Texture {
    return this.#levels[0].texture;
  }

  resize(width: number, height: number): void {
    this.#levels.forEach((level, index) => {
      const shrink = 2 ** (index + 1);
      level.setSize(Math.max(1, Math.round(width / shrink)), Math.max(1, Math.round(height / shrink)));
    });
  }

  draw(renderer: THREE.WebGLRenderer, picture: THREE.WebGLRenderTarget): void {
    this.#levels.forEach((level, index) => {
      this.#shrink.uniforms.isFirst.value = index === 0 ? 1 : 0;
      this.#pass(renderer, this.#shrink, index === 0 ? picture : this.#levels[index - 1], level);
    });
    for (let index = this.#levels.length - 1; index > 0; index--) {
      this.#pass(renderer, this.#grow, this.#levels[index], this.#levels[index - 1]);
    }
  }

  dispose(): void {
    for (const level of this.#levels) level.dispose();
  }

  #pass(renderer: THREE.WebGLRenderer, material: THREE.ShaderMaterial, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget): void {
    material.uniforms.source.value = from.texture;
    material.uniforms.texel.value.set(1 / from.width, 1 / from.height);
    this.#screen.draw(renderer, material, to);
  }
}
