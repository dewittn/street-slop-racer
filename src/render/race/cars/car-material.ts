import * as THREE from "three";
import look from "../../../../config/race-look.json";
import type { CityLights } from "../../lights/city-lights";
import type { RaceLook } from "../../mood";
import { changeShader } from "../../shader-text";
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
    changeShader(shader, {
      vertex: { "void main() {": VERTEX_INPUTS, "#include <begin_vertex>": DAMAGED_POSITION, "#include <color_vertex>": VERTEX_COLOR },
      fragment: {
        "#include <envmap_physical_pars_fragment>": SURROUNDINGS,
        "void main() {": FRAGMENT_INPUTS,
        "#include <color_fragment>": FRAGMENT_COLOR,
        "#include <normal_fragment_begin>": CRUMPLED_NORMAL,
        "#include <roughnessmap_fragment>": "float roughnessFactor = dressing.roughness;",
        "#include <metalnessmap_fragment>": "float metalnessFactor = dressing.metalness;",
        "#include <emissivemap_fragment>": FRAGMENT_GLOW,
        "#include <lights_physical_fragment>": FRAGMENT_COAT,
      },
    });
  };
  return lights.illuminate(material);
}

export function createCarShadowMaterial(): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.crumpling = crumpling;
    changeShader(shader, { vertex: { "void main() {": `${DAMAGE_INPUTS}\nvoid main() {`, "#include <begin_vertex>": DAMAGED_POSITION } });
  };
  return material;
}
