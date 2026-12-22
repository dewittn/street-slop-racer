import * as THREE from "three";
import look from "../../../../config/race-look.json";

const { haze } = look;

export function toSunDirection(heading: number, elevation: number): THREE.Vector3 {
  const around = THREE.MathUtils.degToRad(heading);
  const up = THREE.MathUtils.degToRad(elevation);
  return new THREE.Vector3(Math.sin(around) * Math.cos(up), Math.sin(up), -Math.cos(around) * Math.cos(up));
}

export const sunDirection = toSunDirection(look.sun.heading, look.sun.elevation);

const float = (value: number): string => value.toFixed(5);
const vector = ([x, y, z]: number[]): string => `vec3( ${float(x)}, ${float(y)}, ${float(z)} )`;

export const HAZE_COLOR = `
vec3 hazeColor( vec3 direction ) {
  float towardsSun = max( dot( direction, ${vector(sunDirection.toArray())} ), 0.0 );
  return mix( ${vector(haze.color)}, ${vector(haze.sunward)}, pow( towardsSun, ${float(haze.sunwardFocus)} ) );
}`;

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

const PARS_FRAGMENT = `
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogNear;
  uniform float fogFar;
  varying float vFogDepth;
  varying vec3 vHazeRay;
  ${HAZE_COLOR}
  float hazeAmount() {
    float reach = length( vHazeRay );
    float thick = 1.0 - exp( - pow( reach / ${float(haze.distance)}, ${float(haze.curve)} ) );
    return max( thick, smoothstep( fogNear, fogFar, reach ) );
  }
#endif`;

const FRAGMENT = `
#ifdef USE_FOG
  vec3 hazeDirection = normalize( ( vec4( vHazeRay, 0.0 ) * viewMatrix ).xyz );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, hazeColor( hazeDirection ), hazeAmount() );
#endif`;

export function installHaze(): THREE.Fog {
  THREE.ShaderChunk.fog_pars_vertex = PARS_VERTEX;
  THREE.ShaderChunk.fog_vertex = VERTEX;
  THREE.ShaderChunk.fog_pars_fragment = PARS_FRAGMENT;
  THREE.ShaderChunk.fog_fragment = FRAGMENT;
  return new THREE.Fog(new THREE.Color().fromArray(haze.color), haze.closesFrom, haze.closedAt);
}
