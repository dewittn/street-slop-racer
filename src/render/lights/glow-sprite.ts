import { AddEquation, CustomBlending, OneFactor, PlaneGeometry, ShaderMaterial, Sphere, UniformsLib, UniformsUtils, Vector3, ZeroFactor, type BufferGeometry } from "three";

export type GlowLook = { sizeM: number; leastAngle: number; power: number };
type GlowOptions = { place?: readonly [number, number, number]; isOneSided?: boolean };

const CULLING_REACH_M = 6;

const VERTEX = `
varying vec2 vUv;
varying vec3 vGlow;
uniform vec3 place;
uniform float sizeM;
uniform float leastAngle;
uniform float power;
uniform float oneSided;
#define NEAR_SHARE 0.22
#include <common>
#include <fog_pars_vertex>
void main() {
  vUv = position.xy * 2.0;
  mat4 whole = modelMatrix * instanceMatrix;
  vec3 at = ( whole * vec4( place, 1.0 ) ).xyz;
  vec3 toEye = cameraPosition - at;
  float away = length( toEye );
  float reach = max( sizeM, away * leastAngle );
  vec4 mvPosition = viewMatrix * vec4( at, 1.0 );
  mvPosition.xy += position.xy * 2.0 * reach;
  gl_Position = projectionMatrix * mvPosition;
  vec4 raised = projectionMatrix * ( mvPosition + vec4( 0.0, 0.0, min( 0.35, away * 0.2 ), 0.0 ) );
  gl_Position.z = raised.z / raised.w * gl_Position.w;
  float stands = smoothstep( 0.9, 0.97, whole[ 1 ].y / max( length( whole[ 1 ].xyz ), 1e-4 ) );
  float faces = smoothstep( 0.05, 0.6, dot( toEye / away, whole[ 2 ].xyz / max( length( whole[ 2 ].xyz ), 1e-4 ) ) );
  float isLit = smoothstep( 0.25, 0.6, max( instanceColor.r, max( instanceColor.g, instanceColor.b ) ) );
  float near = mix( NEAR_SHARE, 1.0, smoothstep( 5.0, 28.0, away ) );
  vGlow = instanceColor * power * isLit * mix( stands, faces * near, oneSided ) * sizeM / reach;
  #include <fog_vertex>
}`;

const FRAGMENT = `
varying vec2 vUv;
varying vec3 vGlow;
#include <common>
#include <fog_pars_fragment>
void main() {
  float radius = length( vUv );
  float edge = max( 1.0 - radius, 0.0 );
  float shine = exp( - radius * radius * 26.0 ) + 0.09 * edge * edge * edge;
  #ifdef USE_FOG
    shine *= 1.0 - 0.8 * hazeAmount();
  #endif
  gl_FragColor = vec4( vGlow * shine, 1.0 );
}`;

export function createGlowMaterial({ sizeM, leastAngle, power }: GlowLook, { place = [0, 0, 0], isOneSided = false }: GlowOptions = {}): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      place: { value: new Vector3(...place) },
      sizeM: { value: sizeM },
      leastAngle: { value: leastAngle },
      power: { value: power },
      oneSided: { value: isOneSided ? 1 : 0 },
    },
    fog: true,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneFactor,
  });
}

export function createGlowQuad(place: readonly [number, number, number] = [0, 0, 0]): BufferGeometry {
  const quad = new PlaneGeometry(1, 1);
  quad.boundingSphere = new Sphere(new Vector3(...place), CULLING_REACH_M);
  return quad;
}

export function setGlow({ uniforms }: ShaderMaterial, look: GlowLook | undefined): void {
  uniforms.sizeM.value = look?.sizeM ?? 0;
  uniforms.leastAngle.value = look?.leastAngle ?? 0;
  uniforms.power.value = look?.power ?? 0;
}
