import * as THREE from "three";
import look from "../../../../config/race-look.json";
import type { CityLights } from "../../lights/city-lights";
import type { RaceLook } from "../../mood";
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

const { damage } = look;
const crumpling = { value: new THREE.Vector4(damage.reach, damage.spread, damage.unevenness, damage.buckle) };

type CarInputs = { glyphs: THREE.Texture; surroundings: THREE.IUniform; beacon: THREE.IUniform<THREE.Vector2> };

export function createCarMaterial({ glyphs, surroundings, beacon }: CarInputs, { cars, reflections }: RaceLook, lights: CityLights): THREE.MeshPhysicalMaterial {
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
    beacon,
    blurriest: { value: Math.log2(reflections.size) - 1 },
    fill: { value: reflections.fill },
    gloss: { value: reflections.gloss },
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
  return lights.illuminate(material);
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
