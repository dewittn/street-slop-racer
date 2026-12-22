import { DoubleSide, MeshStandardMaterial, ShaderChunk } from "three";
import { look } from "../look";
import type { LeafPhotos } from "./photo-store";

export type LeafMaterial = { material: MeshStandardMaterial; sway(dt: number): void };

const { foliage: style } = look.props;

const SWAY_INPUTS = `#include <common>
uniform float swayTime;`;

const SWAY = `#include <begin_vertex>
#ifdef USE_INSTANCING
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

const LEAF_NORMAL = ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "1.0");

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

export function createLeafMaterial({ colours, relief }: LeafPhotos): LeafMaterial {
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
    SWAY_M: style.swayM.toFixed(4),
    DISTANT_FILL: style.distantFill.toFixed(4),
    LEAF_WRAP: style.wrap.toFixed(4),
    LEAF_THROUGH: style.through.toFixed(4),
    LEAF_FACE: style.face.toFixed(4),
    LEAF_GLOSS: style.gloss.toFixed(4),
    LEAF_SKY: style.sky.toFixed(4),
    LEAF_SCATTER: style.scatter.toFixed(4),
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.swayTime = time;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", SWAY_INPUTS).replace("#include <begin_vertex>", SWAY);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <map_fragment>", LEAF_COLOUR)
      .replace("#include <normal_fragment_begin>", LEAF_NORMAL)
      .replace("#include <lights_fragment_begin>", LEAF_GLOW)
      .replace("#include <aomap_fragment>", LEAF_CAVITY);
  };
  return { material, sway: (dt) => (time.value = (time.value + dt) % 1000) };
}
