import * as THREE from "three";
import look from "../../../../config/race-look.json";

const DOME_SEGMENTS = 48;
const ENVIRONMENT_SIZE = 256;
const ENVIRONMENT_FAR_M = 100;

const VERTEX = `
varying vec3 vDirection;
void main() {
  vDirection = position;
  vec4 clip = projectionMatrix * mat4( mat3( modelViewMatrix ) ) * vec4( position, 1.0 );
  gl_Position = clip.xyww;
}`;

const FRAGMENT = `
varying vec3 vDirection;
uniform vec3 zenith;
uniform vec3 middle;
uniform vec3 horizon;
uniform vec3 sunColor;
uniform vec3 sunDirection;
uniform vec3 cloudLight;
uniform vec3 cloudShade;
uniform vec3 streetColor;
uniform float cloudCover;
uniform float isEnvironment;
uniform float time;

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

float billows( vec2 p ) {
  float total = 0.0;
  float weight = 0.5;
  for ( int i = 0; i < 5; i ++ ) {
    total += noise( p ) * weight;
    p = p * 2.07 + vec2( 17.3, 9.1 );
    weight *= 0.5;
  }
  return total;
}

vec3 addClouds( vec3 sky, vec3 direction, float glow ) {
  vec2 plane = direction.xz / ( direction.y + 0.16 ) * 1.15 + vec2( time * 0.004, 0.0 );
  float density = smoothstep( 1.0 - cloudCover, 1.25 - cloudCover, billows( plane ) );
  float towardsSun = billows( plane + sunDirection.xz * 0.16 );
  float lit = clamp( 0.75 + ( billows( plane ) - towardsSun ) * 2.4, 0.0, 1.0 );
  vec3 cloud = mix( cloudShade, cloudLight, lit ) + sunColor * glow * 0.35;
  float fade = smoothstep( 0.03, 0.26, direction.y );
  return mix( sky, cloud, density * fade * 0.9 );
}

vec3 addStreets( vec3 sky, vec3 direction ) {
  float angle = atan( direction.x, direction.z ) * 5.0;
  float roofline = 0.24 + noise( vec2( angle, 3.0 ) ) * 0.34;
  float wall = 1.0 - smoothstep( roofline - 0.03, roofline + 0.05, direction.y );
  vec3 facade = streetColor * ( 0.95 + noise( vec2( angle * 0.6, 8.0 ) ) * 0.8 );
  vec3 result = mix( sky, facade, wall );
  return mix( streetColor * 0.42, result, smoothstep( -0.06, 0.02, direction.y ) );
}

void main() {
  vec3 direction = normalize( vDirection );
  float height = max( direction.y, 0.0 );
  vec3 sky = mix( horizon, middle, smoothstep( 0.0, 0.22, height ) );
  sky = mix( sky, zenith, smoothstep( 0.12, 0.85, height ) );
  float towards = max( dot( direction, sunDirection ), 0.0 );
  float glow = pow( towards, 10.0 );
  float aboveHaze = smoothstep( 0.0, 0.12, direction.y );
  sky += sunColor * ( glow * 0.22 + pow( towards, 90.0 ) * 0.35 ) * aboveHaze;
  if ( direction.y > 0.0 ) sky = addClouds( sky, direction, glow );
  float disc = smoothstep( 0.9994, 0.9997, towards );
  sky += sunColor * disc * mix( 2.0, 24.0, isEnvironment );
  if ( isEnvironment > 0.5 ) sky = addStreets( sky, direction );
  gl_FragColor = vec4( sky, 1.0 );
  #include <colorspace_fragment>
}`;

export const sunDirection = new THREE.Vector3().fromArray(look.sun.direction).normalize();

export class Sky {
  readonly dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  readonly fog: THREE.Fog;

  constructor() {
    const { colors, cloudCover } = look.sky;
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        zenith: { value: new THREE.Color(colors.zenith) },
        middle: { value: new THREE.Color(colors.middle) },
        horizon: { value: new THREE.Color(colors.horizon) },
        sunColor: { value: new THREE.Color(colors.sun) },
        cloudLight: { value: new THREE.Color(colors.cloudLight) },
        cloudShade: { value: new THREE.Color(colors.cloudShade) },
        streetColor: { value: new THREE.Color(colors.reflectedStreet) },
        sunDirection: { value: sunDirection },
        cloudCover: { value: cloudCover },
        isEnvironment: { value: 0 },
        time: { value: 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, DOME_SEGMENTS, DOME_SEGMENTS / 2), material);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1;
    this.fog = new THREE.Fog(colors.horizon, look.fog.near, look.fog.far);
  }

  drift(dt: number): void {
    this.dome.material.uniforms.time.value += dt;
  }

  bakeEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
    const { isEnvironment } = this.dome.material.uniforms;
    const generator = new THREE.PMREMGenerator(renderer);
    const stage = new THREE.Scene();
    stage.add(this.dome);
    isEnvironment.value = 1;
    const target = generator.fromScene(stage, 0, 0.1, ENVIRONMENT_FAR_M, { size: ENVIRONMENT_SIZE });
    isEnvironment.value = 0;
    generator.dispose();
    stage.remove(this.dome);
    return target;
  }

  dispose(): void {
    this.dome.geometry.dispose();
    this.dome.material.dispose();
  }
}
