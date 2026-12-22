import * as THREE from "three";
import look from "../../../../config/race-look.json";

const VERTEX_INPUTS = `
attribute vec4 finish;
attribute vec3 carPaint;
attribute float carBrake;
varying vec4 vFinish;
varying float vBrake;
void main() {`;

const VERTEX_COLOR = `
#include <color_vertex>
vColor.rgb *= mix( vec3( 1.0 ), carPaint, finish.x );
vFinish = finish;
vBrake = carBrake;`;

const FRAGMENT_INPUTS = `
varying vec4 vFinish;
varying float vBrake;
uniform vec2 headGlow;
uniform vec2 tailGlow;
void main() {`;

const FRAGMENT_GLOW = `
#include <emissivemap_fragment>
float isHead = step( 0.5, vFinish.w ) * step( vFinish.w, 1.5 );
float isTail = step( 1.5, vFinish.w );
totalEmissiveRadiance += diffuseColor.rgb * ( isHead * headGlow.x + isTail * mix( tailGlow.x, tailGlow.y, vBrake ) );`;

const FRAGMENT_COAT = `
#include <lights_physical_fragment>
material.clearcoat *= max( vFinish.x, step( vFinish.y, 0.1 ) );`;

export function createCarMaterial(environment: THREE.Texture): THREE.MeshPhysicalMaterial {
  const { clearcoat, clearcoatRoughness, reflections, headlightGlow, taillightGlow, brakeGlow } = look.cars;
  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    clearcoat,
    clearcoatRoughness,
    envMap: environment,
    envMapIntensity: reflections,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.headGlow = { value: new THREE.Vector2(headlightGlow, 0) };
    shader.uniforms.tailGlow = { value: new THREE.Vector2(taillightGlow, brakeGlow) };
    shader.vertexShader = shader.vertexShader
      .replace("void main() {", VERTEX_INPUTS)
      .replace("#include <color_vertex>", VERTEX_COLOR);
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", FRAGMENT_INPUTS)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vFinish.y;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vFinish.z;")
      .replace("#include <emissivemap_fragment>", FRAGMENT_GLOW)
      .replace("#include <lights_physical_fragment>", FRAGMENT_COAT);
  };
  return material;
}
