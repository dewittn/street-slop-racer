import { Color, MeshStandardMaterial, type MeshStandardMaterialParameters } from "three";
import { look } from "./look";
import type { TileSet } from "./tile-set";

type Shader = Parameters<MeshStandardMaterial["onBeforeCompile"]>[0];

const TILE_VERTEX_INPUTS = `#include <common>
attribute vec2 tile;
varying vec2 vTile;
varying vec2 vTileUv;`;

const TILE_VERTEX = `#include <uv_vertex>
vTile = tile;
vTileUv = uv;`;

const TILE_FRAGMENT_INPUTS = `#include <common>
uniform sampler2DArray tiles;
varying vec2 vTile;
varying vec2 vTileUv;`;

const TILE_COLOUR = `vec4 tileTexel = texture( tiles, vec3( vTileUv, floor( vTile.x + 0.5 ) ) );
float skyGloss = 1.0 - smoothstep( 0.05, 0.42, tileTexel.a );
diffuseColor.rgb *= tileTexel.rgb * mix( vec3( 1.0 ), vColor.rgb, smoothstep( 0.58, 0.95, tileTexel.a ) ) * vTile.y;`;

const TILE_ROUGHNESS = `float roughnessFactor = mix( roughness, 0.18, skyGloss );`;

const SKY_INPUTS = `#include <common>
uniform vec3 skyZenith;
uniform vec3 skyHorizon;
uniform vec3 skyGround;`;

const SKY_SHEEN = `#include <emissivemap_fragment>
vec3 sheenView = normalize( vViewPosition );
vec3 sheenRay = reflect( - sheenView, normal );
float sheenUp = dot( sheenRay, viewMatrix[ 1 ].xyz );
vec3 sheenSky = mix( skyHorizon, skyZenith, smoothstep( 0.02, 0.55, sheenUp ) );
sheenSky = mix( skyGround, sheenSky, smoothstep( -0.12, 0.03, sheenUp ) );
float sheenEdge = pow( 1.0 - saturate( dot( sheenView, normal ) ), 4.0 );
totalEmissiveRadiance += sheenSky * skyGloss * ( skySheenBase + skySheenEdge * sheenEdge );`;

export function createTiledMaterial(tiles: TileSet, parameters: MeshStandardMaterialParameters = {}): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.92, metalness: 0, vertexColors: true, ...parameters });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.tiles = { value: tiles.texture };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", TILE_VERTEX_INPUTS)
      .replace("#include <uv_vertex>", TILE_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", TILE_FRAGMENT_INPUTS)
      .replace("#include <map_fragment>", TILE_COLOUR)
      .replace("#include <color_fragment>", "")
      .replace("#include <roughnessmap_fragment>", TILE_ROUGHNESS);
    addSkySheen(shader, 0.14, 0.6);
  };
  return material;
}

export function addSkySheen(shader: Shader, base: number, edge: number): void {
  const { zenith, horizon, ground } = look.sky;
  shader.uniforms.skyZenith = { value: new Color(zenith) };
  shader.uniforms.skyHorizon = { value: new Color(horizon) };
  shader.uniforms.skyGround = { value: new Color(ground) };
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", SKY_INPUTS)
    .replace("#include <emissivemap_fragment>", SKY_SHEEN.replace("skySheenBase", base.toFixed(2)).replace("skySheenEdge", edge.toFixed(2)));
}
