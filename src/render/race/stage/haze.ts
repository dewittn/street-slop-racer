import * as THREE from "three";
import type { RaceLook } from "../../mood";

type HazeLook = Pick<RaceLook, "haze" | "sun">;

export function toSunDirection({ heading, elevation }: Pick<RaceLook["sun"], "heading" | "elevation">): THREE.Vector3 {
  const around = THREE.MathUtils.degToRad(heading);
  const up = THREE.MathUtils.degToRad(elevation);
  return new THREE.Vector3(Math.sin(around) * Math.cos(up), Math.sin(up), -Math.cos(around) * Math.cos(up));
}

const float = (value: number): string => value.toFixed(5);
const vector = ([x, y, z]: number[]): string => `vec3( ${float(x)}, ${float(y)}, ${float(z)} )`;

export function hazeColor({ haze, sun }: HazeLook): string {
  return `
vec3 hazeColor( vec3 direction ) {
  float towardsSun = max( dot( direction, ${vector(toSunDirection(sun).toArray())} ), 0.0 );
  return mix( ${vector(haze.color)}, ${vector(haze.sunward)}, pow( towardsSun, ${float(haze.sunwardFocus)} ) );
}`;
}

const PARS_VERTEX = `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vHazeRay;
#endif`;

const VERTEX = `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vHazeRay = mvPosition.xyz;
#endif`;

const parsFragment = (look: HazeLook): string => `
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogNear;
  uniform float fogFar;
  varying float vFogDepth;
  varying vec3 vHazeRay;
  ${hazeColor(look)}
  float hazeAmount() {
    float reach = length( vHazeRay );
    float thick = 1.0 - exp( - pow( reach / ${float(look.haze.distance)}, ${float(look.haze.curve)} ) );
    return max( thick, smoothstep( fogNear, fogFar, reach ) );
  }
#endif`;

const FRAGMENT = `
#ifdef USE_FOG
  vec3 hazeDirection = normalize( ( vec4( vHazeRay, 0.0 ) * viewMatrix ).xyz );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, hazeColor( hazeDirection ), hazeAmount() );
#endif`;

export function installHaze(look: HazeLook): THREE.Fog {
  const { color, closesFrom, closedAt } = look.haze;
  THREE.ShaderChunk.fog_pars_vertex = PARS_VERTEX;
  THREE.ShaderChunk.fog_vertex = VERTEX;
  THREE.ShaderChunk.fog_pars_fragment = parsFragment(look);
  THREE.ShaderChunk.fog_fragment = FRAGMENT;
  return new THREE.Fog(new THREE.Color().fromArray(color), closesFrom, closedAt);
}
