import * as THREE from "three";
import look from "../../../../config/race-look.json";
import {
  FRAGMENT_COAT,
  FRAGMENT_COLOR,
  FRAGMENT_GLOW,
  FRAGMENT_INPUTS,
  SURROUNDINGS,
  VERTEX_COLOR,
  VERTEX_INPUTS,
} from "./car-shaders";
import { CRUMPLED_NORMAL, DAMAGE_INPUTS, DAMAGED_POSITION } from "./damage-shaders";

const { cars, damage } = look;
const crumpling = { value: new THREE.Vector4(damage.reach, damage.spread, damage.unevenness, damage.buckle) };

export function createCarMaterial(glyphs: THREE.Texture, surroundings: THREE.IUniform): THREE.MeshPhysicalMaterial {
  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    clearcoat: cars.clearcoat,
    clearcoatRoughness: cars.clearcoatRoughness,
    shadowSide: THREE.DoubleSide,
  });
  const { from, to, strength, dulling } = cars.grime;
  const uniforms = {
    headGlow: { value: new THREE.Vector2(cars.runningLightGlow, cars.headlightGlow) },
    tailGlow: { value: new THREE.Vector2(cars.taillightGlow, cars.brakeGlow) },
    grime: { value: new THREE.Vector4(from, to, strength, dulling) },
    grimeColor: { value: new THREE.Color(cars.grime.color) },
    flake: { value: cars.flake },
    glyphs: { value: glyphs },
    crumpling,
    surroundings,
    blurriest: { value: Math.log2(look.reflections.size) - 1 },
    fill: { value: look.reflections.fill },
    gloss: { value: look.reflections.gloss },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("void main() {", VERTEX_INPUTS)
      .replace("#include <begin_vertex>", DAMAGED_POSITION)
      .replace("#include <color_vertex>", VERTEX_COLOR);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <envmap_physical_pars_fragment>", SURROUNDINGS)
      .replace("void main() {", FRAGMENT_INPUTS)
      .replace("#include <color_fragment>", FRAGMENT_COLOR)
      .replace("#include <normal_fragment_begin>", CRUMPLED_NORMAL)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = dressing.roughness;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = dressing.metalness;")
      .replace("#include <emissivemap_fragment>", FRAGMENT_GLOW)
      .replace("#include <lights_physical_fragment>", FRAGMENT_COAT);
  };
  return material;
}

export function createCarShadowMaterial(): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.crumpling = crumpling;
    shader.vertexShader = shader.vertexShader
      .replace("void main() {", `${DAMAGE_INPUTS}\nvoid main() {`)
      .replace("#include <begin_vertex>", DAMAGED_POSITION);
  };
  return material;
}
