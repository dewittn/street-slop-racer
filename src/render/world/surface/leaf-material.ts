import { Color, DoubleSide, MeshStandardMaterial, ShaderChunk } from "three";
import { createRandom, pick } from "../../../geo/random";
import type { CityLights } from "../../lights/city-lights";
import { changeShader, float, replaceIn } from "../../shader-text";
import { look } from "../look";
import type { LeafPhotos } from "./photo-store";

export type LeafMaterial = { material: MeshStandardMaterial; sway(dt: number): void };

const { foliage: style } = look.props;

const COLOUR_JITTER = 0.12;

const SWAY_INPUTS = `#include <common>
uniform float swayTime;
attribute vec4 card;`;

const SWAY = `#include <begin_vertex>
#ifdef USE_INSTANCING
	float plantGap = distance( cameraPosition, instanceMatrix[ 3 ].xyz );
	transformed *= 1.0 - smoothstep( HIDDEN_FROM_M, HIDDEN_TO_M, plantGap );
	if ( card.w >= 0.0 ) {
		float cardFar = smoothstep( FAR_FROM_M, FAR_TO_M, plantGap );
		float cardSize = card.w >= 1.0 ? mix( 1.0, card.w - 1.0, cardFar ) : 1.0 - smoothstep( card.w * 0.6, card.w * 0.6 + 0.4, cardFar );
		transformed = card.xyz + ( transformed - card.xyz ) * cardSize;
	}
	vec2 swayRoot = instanceMatrix[ 3 ].xz;
	float swayReach = SWAY_M * smoothstep( 1.5, 7.0, position.y );
	transformed.x += swayReach * sin( swayTime * 1.3 + swayRoot.x * 0.37 + position.y * 0.9 );
	transformed.z += swayReach * sin( swayTime * 1.1 + swayRoot.y * 0.41 + position.x * 1.3 );
#endif`;

const LEAF_COLOUR = `vec2 leafSize = vec2( textureSize( map, 0 ) );
vec2 leafDx = dFdx( vMapUv * leafSize );
vec2 leafDy = dFdy( vMapUv * leafSize );
float leafLevel = max( 0.0, 0.5 * log2( max( dot( leafDx, leafDx ), dot( leafDy, leafDy ) ) ) );
vec4 leafTexel = texture2D( map, vMapUv );
diffuseColor.rgb *= leafTexel.rgb;
diffuseColor.a = clamp( leafTexel.a * ( 1.0 + leafLevel * DISTANT_FILL ), 0.0, 1.0 );`;

const LEAF_NORMAL = replaceIn(ShaderChunk.normal_fragment_begin, "normal_fragment_begin", "gl_FrontFacing ? 1.0 : - 1.0", "1.0");

const LAMPS_ON_LEAVES = 2;
const LEAF_GLOW = `#include <lights_fragment_begin>
#if NUM_SUN_LIGHTS > 0 || NUM_DIR_LIGHTS > 0
	float leafBehind = saturate( dot( - geometryNormal, directLight.direction ) );
	float leafThrough = pow( saturate( dot( - geometryViewDir, directLight.direction ) ), 4.0 );
	vec3 leafLight = diffuseColor.rgb * vec3( 1.2, 1.25, 0.5 ) * RECIPROCAL_PI;
	#if NUM_SUN_LIGHTS > 0
		vec3 leafSun = sunLights[ 0 ].color;
	#else
		vec3 leafSun = directionalLights[ 0 ].color;
	#endif
	reflectedLight.directDiffuse *= LEAF_FACE;
	reflectedLight.directSpecular *= LEAF_GLOSS;
	reflectedLight.directDiffuse += directLight.color * leafLight * ( LEAF_WRAP * leafBehind + LEAF_THROUGH * leafThrough );
	reflectedLight.directDiffuse += leafSun * leafLight * LEAF_SCATTER * dot( vColor.rgb, vec3( 0.333 ) );
#endif`;

const LEAF_CAVITY = `reflectedLight.indirectDiffuse *= LEAF_SKY;
reflectedLight.indirectSpecular *= 0.35 * dot( vColor.rgb, vec3( 0.333 ) );`;

export function createLeafMaterial({ colours, relief }: LeafPhotos, lights: CityLights): LeafMaterial {
  const material = new MeshStandardMaterial({
    map: colours,
    normalMap: relief,
    vertexColors: true,
    roughness: style.roughness,
    alphaTest: style.alphaTest,
    alphaToCoverage: true,
    side: DoubleSide,
  });
  const time = { value: 0 };
  Object.assign(material.defines ?? {}, {
    HIDDEN_FROM_M: float(style.hiddenFromM, 1),
    HIDDEN_TO_M: float(style.hiddenToM, 1),
    FAR_FROM_M: float(style.farFromM, 1),
    FAR_TO_M: float(style.farToM, 1),
    SWAY_M: float(style.swayM, 4),
    DISTANT_FILL: float(style.distantFill, 4),
    LEAF_WRAP: float(style.wrap, 4),
    LEAF_THROUGH: float(style.through, 4),
    LEAF_FACE: float(style.face, 4),
    LEAF_GLOSS: float(style.gloss, 4),
    LEAF_SKY: float(style.sky, 4),
    LEAF_SCATTER: float(style.scatter, 4),
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.swayTime = time;
    changeShader(shader, {
      vertex: { "#include <common>": SWAY_INPUTS, "#include <begin_vertex>": SWAY },
      fragment: {
        "#include <map_fragment>": LEAF_COLOUR,
        "#include <normal_fragment_begin>": LEAF_NORMAL,
        "#include <lights_fragment_begin>": LEAF_GLOW,
        "#include <aomap_fragment>": LEAF_CAVITY,
      },
    });
  };
  return { material: lights.illuminate(material, LAMPS_ON_LEAVES), sway: (dt) => (time.value = (time.value + dt) % 1000) };
}

export function leafTint(tints: readonly string[], seed: number): Color {
  const random = createRandom(seed + look.seed);
  return new Color(pick(tints, random)).multiplyScalar(1 - COLOUR_JITTER + random() * COLOUR_JITTER * 2);
}
