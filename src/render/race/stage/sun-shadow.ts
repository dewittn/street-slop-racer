import * as THREE from "three";

const TAPS = 5;
const GOLDEN_ANGLE = 2.399963229728653;

const MATRICES = `
		#define SUN_LIGHT_CASCADES 2
		uniform mat4 sunShadowMatrix[ NUM_SUN_LIGHT_SHADOWS * SUN_LIGHT_CASCADES ];`;

const LOOKS = `
		struct SunLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SunLightShadow sunLightShadows[ NUM_SUN_LIGHT_SHADOWS ];`;

const SPOTS = `
		varying vec3 vSunShadowSpot[ NUM_SUN_LIGHT_SHADOWS * SUN_LIGHT_CASCADES ];
		varying float vSunShadowDepth;`;

const FIND_SPOTS = `vSunShadowDepth = - mvPosition.z;
		for ( int i = 0; i < NUM_SUN_LIGHT_SHADOWS * SUN_LIGHT_CASCADES; i ++ ) {
			vec3 pushed = shadowWorldNormal * sunLightShadows[ i / SUN_LIGHT_CASCADES ].shadowNormalBias;
			vSunShadowSpot[ i ] = ( sunShadowMatrix[ i ] * vec4( worldPosition.xyz + pushed, 1.0 ) ).xyz;
		}`;

function disk(): string {
  const spots = Array.from({ length: TAPS }, (_, i) => {
    const [away, angle] = [Math.sqrt((i + 0.5) / TAPS), i * GOLDEN_ANGLE];
    return `vec2( ${(Math.cos(angle) * away).toFixed(9)}, ${(Math.sin(angle) * away).toFixed(9)} )`;
  });
  return `const vec2 SUN_DISK[ ${TAPS} ] = vec2[ ${TAPS} ]( ${spots.join(", ")} );`;
}

const LOOK_UP = `
		${disk()}

		float sunShadowAt( sampler2DShadow shadowMap, vec3 spot, mat2 turn ) {
			if ( spot.x < 0.0 || spot.x > 1.0 || spot.y < 0.0 || spot.y > 1.0 || spot.z > 1.0 ) return 1.0;
			float lit = 0.0;
			for ( int i = 0; i < ${TAPS}; i ++ ) lit += texture( shadowMap, vec3( spot.xy + turn * SUN_DISK[ i ], spot.z ) );
			return lit / ${TAPS}.0;
		}

		float getSunShadow( sampler2DShadow shadowMap, SunLightShadow look, int shadowIndex ) {
			int first = shadowIndex * SUN_LIGHT_CASCADES;
			vec4 near = sunShadowCascade[ first ];
			vec4 far = sunShadowCascade[ first + 1 ];
			if ( vSunShadowDepth >= far.y ) return 1.0;
			float spin = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
			vec2 radius = look.shadowRadius / look.shadowMapSize;
			vec2 across = vec2( cos( spin ), sin( spin ) );
			mat2 turn = mat2( across * radius, vec2( - across.y, across.x ) * radius );
			vec3 bias = vec3( 0.0, 0.0, look.shadowBias );
			float lit = 1.0;
			if ( vSunShadowDepth >= near.z ) lit = mix( sunShadowAt( shadowMap, vSunShadowSpot[ first + 1 ] + bias, turn ), 1.0, smoothstep( far.z, far.y, vSunShadowDepth ) );
			if ( vSunShadowDepth < near.y ) lit = mix( sunShadowAt( shadowMap, vSunShadowSpot[ first ] + bias, turn ), lit, smoothstep( near.z, near.y, vSunShadowDepth ) );
			return mix( 1.0, lit, look.shadowIntensity );
		}`;

type Chunk = "shadowmap_pars_vertex" | "shadowmap_vertex" | "shadowmap_pars_fragment";

const CHANGES: readonly [Chunk, RegExp, string][] = [
  ["shadowmap_pars_vertex", /varying vec4 vSunShadowWorldPosition;\s*varying vec3 vSunShadowWorldNormal;/, MATRICES + LOOKS + SPOTS],
  ["shadowmap_vertex", /vSunShadowWorldPosition = [^;]*;\s*vSunShadowWorldNormal = [^;]*;/, FIND_SPOTS],
  ["shadowmap_pars_fragment", /varying vec4 vSunShadowWorldPosition;\s*varying vec3 vSunShadowWorldNormal;/, SPOTS],
  ["shadowmap_pars_fragment", /float getSunShadow\([\s\S]*?return shadow;\s*\}/, LOOK_UP],
];

export function installSunShadow(): void {
  for (const [chunk, from, to] of CHANGES) {
    const source = THREE.ShaderChunk[chunk];
    if (source.includes(to)) continue;
    if (!from.test(source)) throw new Error(`Three.js has changed its "${chunk}" shader, so the sun shadow doesn't fit it any more.`);
    THREE.ShaderChunk[chunk] = source.replace(from, () => to);
  }
}
