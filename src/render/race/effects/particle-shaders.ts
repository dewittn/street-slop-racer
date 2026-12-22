export const SMOKE_FRAGMENT = `
varying vec2 vUv;
varying vec4 vTint;
varying float vAbove;
uniform vec3 sunInView;
uniform vec3 shade;
uniform float brightness;
#include <common>
#include <fog_pars_fragment>

float hash( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}

float noise( vec2 p ) {
  vec2 cell = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  float low = mix( hash( cell ), hash( cell + vec2( 1.0, 0.0 ) ), f.x );
  float high = mix( hash( cell + vec2( 0.0, 1.0 ) ), hash( cell + vec2( 1.0, 1.0 ) ), f.x );
  return mix( low, high, f.y );
}

void main() {
  float lumps = noise( vUv * 2.2 + vTint.a * 3.0 ) * 0.6 + noise( vUv * 5.0 - 3.1 ) * 0.4;
  float radius = length( vUv ) + ( lumps - 0.5 ) * 0.55;
  float body = 1.0 - smoothstep( 0.15, 0.95, radius );
  float alpha = body * vTint.a * smoothstep( - 0.05, 0.55, vAbove );
  if ( alpha < 0.004 ) discard;
  vec3 normal = vec3( vUv, sqrt( max( 0.0, 1.0 - dot( vUv, vUv ) ) ) );
  float lit = clamp( dot( normal, sunInView ) * 0.45 + 0.55 + ( lumps - 0.5 ) * 0.35, 0.0, 1.0 );
  gl_FragColor = vec4( mix( shade * vTint.rgb, vTint.rgb, lit ) * brightness, alpha );
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export const SPARK_FRAGMENT = `
varying vec2 vUv;
varying vec4 vTint;
varying float vHaze;
#include <common>
#include <fog_pars_fragment>
void main() {
  float core = 1.0 - smoothstep( 0.0, 1.0, length( vUv ) );
  core = mix( core, core * core * core, vHaze );
  vec3 color = mix( vTint.rgb, vec3( 1.0, 0.93, 0.7 ), core * core * 0.6 );
  gl_FragColor = vec4( color, core * vTint.a );
  #include <colorspace_fragment>
}`;
