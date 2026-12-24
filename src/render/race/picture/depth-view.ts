import * as THREE from "three";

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

export class DepthView {
  readonly uniforms;

  constructor(depthMap: THREE.Texture) {
    this.uniforms = {
      depthMap: { value: depthMap },
      lens: { value: new THREE.Vector2() },
      range: { value: new THREE.Vector2() },
      texel: { value: new THREE.Vector2() },
    };
  }

  resize(width: number, height: number): void {
    this.uniforms.texel.value.set(1 / width, 1 / height);
  }

  aim(camera: THREE.PerspectiveCamera): void {
    const height = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2);
    this.uniforms.lens.value.set(height * camera.aspect, height);
    this.uniforms.range.value.set(camera.near, camera.far);
  }
}
