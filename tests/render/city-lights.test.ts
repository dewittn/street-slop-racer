import { describe, expect, test } from "bun:test";
import { Color, Matrix4, MeshStandardMaterial, ShaderLib, Vector3, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from "three";
import settings from "../../config/city-lights.json";
import type { Prop } from "../../src/world/city";
import { CityLights } from "../../src/render/lights/city-lights";
import { moodFor } from "../../src/render/mood";
import { lampSpotOf } from "../../src/render/world/lamp-spots";
import { look } from "../../src/render/world/look";
import { windowLightUniforms } from "../../src/render/world/surface/window-lights";

const night = moodFor("night").lights;
const lamp: Prop = { id: 7, kind: "lamp", x: 10, y: 2, z: -4, heading: 0.4, scale: 1, radius: 0.2 };

function compiled(material: MeshStandardMaterial): string {
  const { vertexShader, fragmentShader } = ShaderLib.standard;
  const shader = { uniforms: {}, vertexShader, fragmentShader } as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, undefined as unknown as WebGLRenderer);
  return shader.fragmentShader;
}

describe("CityLights", () => {
  test("leaves a material's shader alone until the lights are on", () => {
    const lights = new CityLights();
    const material = lights.illuminate(new MeshStandardMaterial());
    const unlitKey = material.customProgramCacheKey();
    expect(compiled(material)).toBe(ShaderLib.standard.fragmentShader);
    lights.use(night);
    expect(compiled(material)).toContain("lampsAt( litAt");
    expect(material.customProgramCacheKey()).not.toBe(unlitKey);
    lights.use(undefined);
    expect(compiled(material)).toBe(ShaderLib.standard.fragmentShader);
    expect(material.customProgramCacheKey()).toBe(unlitKey);
  });

  test("gives materials with different shaders different programs", () => {
    const lights = new CityLights();
    const painted = new MeshStandardMaterial();
    painted.onBeforeCompile = (shader) => (shader.fragmentShader += "// painted");
    expect(lights.illuminate(painted).customProgramCacheKey()).not.toBe(lights.illuminate(new MeshStandardMaterial()).customProgramCacheKey());
  });

  test("points the headlights where the car points", () => {
    const lights = new CityLights();
    lights.use(night);
    lights.aimBeams(new Matrix4().makeRotationY(Math.PI / 2).setPosition(5, 1, 0), { y: 0.6, z: -2 }, 1);
    const { beamAt, beamAhead, beamLight } = lights.uniforms;
    expect(beamAhead.value.distanceTo(new Vector3(-1, 0, 0))).toBeCloseTo(0, 5);
    expect(beamAt.value.distanceTo(new Vector3(3, 1.6, 0))).toBeCloseTo(0, 5);
    expect(beamLight.value.r).toBeGreaterThan(0);
    lights.aimBeams(new Matrix4(), { y: 0.6, z: -2 }, 0);
    expect(beamLight.value.equals(new Color(0, 0, 0))).toBe(true);
  });
});

describe("street lamps", () => {
  test("shine from the lamp's head and look the same each time", () => {
    const spot = lampSpotOf(lamp);
    expect(Math.hypot(spot.x - lamp.x, spot.z - lamp.z)).toBeCloseTo(look.props.lamp.reachM);
    expect(spot.y).toBeGreaterThan(lamp.y + look.props.lamp.heightM - 0.5);
    expect(settings.lampTones[spot.tone]).toBeDefined();
    expect(lampSpotOf(lamp)).toEqual(spot);
  });
});

describe("window lights", () => {
  test("every kind of window and ground floor has its own habits", () => {
    const names = Object.keys(settings.groundFloors).concat(look.groundFloors.shops.map((_, i) => `shop-${i}`));
    const { windowLights, groundLights, roomTones } = windowLightUniforms({ count: names.length, layerOf: (name) => names.indexOf(name) });
    expect(windowLights.value).toHaveLength(Object.keys(look.windowStyles).length);
    for (const { x: share, z: firstTone, w: tones } of windowLights.value) {
      expect(share).toBeGreaterThan(0);
      expect(share).toBeLessThan(1);
      expect(firstTone + tones).toBeLessThanOrEqual(roomTones.value.length);
    }
    expect(groundLights.value[names.indexOf("shop-0")].x).toBe(settings.groundFloors.shop.share);
  });
});
