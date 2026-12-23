import * as THREE from "three";
import type { PaintedSky } from "../../mood";

export const PAINTED_SKY = `
uniform vec3 zenith;
uniform vec3 middleSky;
uniform vec3 horizon;
uniform vec2 skyBands;
uniform vec3 glow;
uniform float glowFocus;
uniform float glowHeight;
uniform vec3 cloudLit;
uniform vec3 cloudDark;
uniform vec2 cloudCover;
uniform float stars;

float starAt( vec3 direction ) {
  vec3 cell = floor( direction * 190.0 );
  vec3 luck = fract( cell * vec3( 0.1031, 0.1030, 0.0973 ) );
  luck += dot( luck, luck.yxz + 33.33 );
  float pick = fract( ( luck.x + luck.y ) * luck.z );
  float gap = length( fract( direction * 190.0 ) - 0.5 );
  return step( 0.9965, pick ) * smoothstep( 0.42, 0.05, gap ) * ( 0.3 + fract( pick * 9731.0 ) );
}

vec3 paintedSky( vec3 direction, vec3 photo ) {
  float up = max( direction.y, 0.0 );
  vec3 air = mix( horizon, middleSky, smoothstep( 0.0, skyBands.x, up ) );
  air = mix( air, zenith, smoothstep( skyBands.x * 0.5, skyBands.y, up ) );
  float sunward = dot( direction, sunDirection ) * 0.5 + 0.5;
  air += glow * pow( sunward, glowFocus ) * exp( - up * glowHeight );
  float cloud = smoothstep( cloudCover.x, cloudCover.y, photo.r / max( photo.b, 1e-4 ) ) * smoothstep( 0.02, 0.16, up );
  float body = clamp( luminance( photo ) * 0.9, 0.0, 1.0 );
  vec3 lit = mix( cloudDark, cloudLit, body * mix( 0.35, 1.0, pow( sunward, 1.6 ) ) );
  air += stars * starAt( direction ) * smoothstep( 0.08, 0.5, up ) * ( 1.0 - cloud );
  return mix( air, lit, cloud * 0.85 );
}`;

export function paintedUniforms(look: PaintedSky): Record<string, THREE.IUniform> {
  const colour = (parts: number[]) => ({ value: new THREE.Vector3().fromArray(parts) });
  const pair = (parts: number[]) => ({ value: new THREE.Vector2().fromArray(parts) });
  return {
    zenith: colour(look.zenith),
    middleSky: colour(look.middle),
    horizon: colour(look.horizon),
    skyBands: pair(look.bands),
    glow: colour(look.glow),
    glowFocus: { value: look.glowFocus },
    glowHeight: { value: look.glowHeight },
    cloudLit: colour(look.cloudLit),
    cloudDark: colour(look.cloudDark),
    cloudCover: pair(look.cloudCover),
    stars: { value: look.stars },
  };
}
