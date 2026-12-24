import { describe, expect, test } from "bun:test";
import { ShaderLib, Texture, Vector2, type Material, type Mesh, type MeshStandardMaterial, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from "three";
import { CityLights } from "../../src/render/lights/city-lights";
import { moodFor } from "../../src/render/mood";
import { createCarMaterial, createCarShadowMaterial } from "../../src/render/race/cars/car-material";
import { ResourceBin } from "../../src/render/world/resource-bin";
import { createLeafMaterial } from "../../src/render/world/surface/leaf-material";
import { SurfaceMaterials, type SurfaceKind } from "../../src/render/world/surface/surface-material";
import { buildWater } from "../../src/render/world/water-mesh";
import type { City } from "../../src/world/city";

const night = moodFor("night");
const lights = new CityLights();
lights.use(night.lights);
const picture = new Texture() as never;
const paintings = { texture: picture, count: 1, interiors: ["interior-0"], layerOf: () => 0 };
const surfaces = new SurfaceMaterials({ colours: picture, reliefs: picture }, paintings, lights);

function compiled(material: Material, { vertexShader, fragmentShader } = ShaderLib.physical): { vertex: string; fragment: string } {
  const shader = { uniforms: {}, vertexShader, fragmentShader } as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, undefined as unknown as WebGLRenderer);
  return { vertex: shader.vertexShader, fragment: shader.fragmentShader };
}

function waterMaterial(): MeshStandardMaterial {
  const sea = { waterLevels: new Map(), landscape: { hasCoastline: true }, ground: { terrain: { seaLevel: 0, shape: { half: 100 } } } };
  const { meshes } = buildWater(sea as unknown as City, lights, new ResourceBin());
  return (meshes[0] as Mesh).material as MeshStandardMaterial;
}

describe("the shaders of the city and its cars", () => {
  const kinds: SurfaceKind[] = ["solid", "facade", "bark", "plain", "road", "markings", "sidewalk", "ground"];
  test.each(kinds)("a %s surface shows its photo, the sun and the street lamps", (kind) => {
    const { vertex, fragment } = compiled(surfaces.create(kind));
    expect(vertex).toContain("attribute vec4 surface;");
    expect(fragment).toContain("painted.colour");
    expect(fragment).not.toContain("#include <map_fragment>");
    expect(fragment).toContain("lampsAt( litAt");
  });

  test.each(["road", "markings", "sidewalk"] as const)("rain wets a %s", (kind) => {
    expect(compiled(surfaces.create(kind)).fragment).toContain("gl_FragColor.a += soaked;");
  });

  test("leaves sway, let light through and never turn their normal around", () => {
    const { vertex, fragment } = compiled(createLeafMaterial({ colours: picture, relief: picture }, lights).material);
    expect(vertex).toContain("swayTime * 1.3");
    expect(fragment).toContain("LEAF_THROUGH * leafThrough");
    expect(fragment).not.toContain("gl_FrontFacing ? 1.0 : - 1.0");
    expect(fragment).toContain("lampsAt( litAt");
  });

  test("water has crossed ripples and shines under the lamps", () => {
    const { fragment } = compiled(waterMaterial());
    expect(fragment).toContain("normal = normalize( tbn * ripple );");
    expect(fragment).toContain("lampsAt( litAt");
  });

  test("cars show their paint, their damage and their lamps", () => {
    const inputs = { glyphs: picture, surroundings: { value: null }, beacon: { value: new Vector2() } };
    const { vertex, fragment } = compiled(createCarMaterial(inputs, night.look, lights));
    expect(vertex).toContain("vec3 transformed = damaged( position );");
    expect(fragment).toContain("Dressing dressing = hurtSurface( diffuseColor.rgb );");
    expect(fragment).toContain("totalEmissiveRadiance += dressing.glow;");
    expect(fragment).toContain("lampsAt( litAt");
  });

  test("a dented car throws a dented shadow", () => {
    expect(compiled(createCarShadowMaterial(), ShaderLib.depth).vertex).toContain("vec3 transformed = damaged( position );");
  });
});
