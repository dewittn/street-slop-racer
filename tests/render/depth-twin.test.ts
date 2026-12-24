import { describe, expect, test } from "bun:test";
import { CubeCamera, MeshBasicMaterial, PerspectiveCamera, WebGLCubeRenderTarget } from "three";
import { createDepthMaterial, depthTwinOf, showDepthTwins } from "../../src/render/depth-twin";
import { meshFrom } from "../../src/render/world/chunk-mesh";
import { MeshBuilder } from "../../src/render/world/mesh-builder";

const wall = () => {
  const builder = new MeshBuilder();
  builder.box(0, 1, 0, 2, 2, 2);
  return meshFrom(builder, "buildings", new MeshBasicMaterial(), { castShadow: true, renderOrder: 2, isSolid: true });
};

describe("depthTwinOf", () => {
  test("draws the same shape before anything else, without colour or shadow", () => {
    const mesh = wall();
    const twin = depthTwinOf(mesh, createDepthMaterial());
    expect(twin.geometry).toBe(mesh.geometry);
    expect(twin.renderOrder).toBeLessThan(mesh.renderOrder);
    expect(twin.castShadow).toBe(false);
    expect((twin.material as MeshBasicMaterial).colorWrite).toBe(false);
  });

  test("lies just behind the shape, so the shape itself is never hidden by it", () => {
    const { polygonOffset, polygonOffsetFactor, polygonOffsetUnits } = createDepthMaterial();
    expect(polygonOffset).toBe(true);
    expect(polygonOffsetFactor).toBeGreaterThan(0);
    expect(polygonOffsetUnits).toBeGreaterThan(0);
  });
});

describe("showDepthTwins", () => {
  test("shows twins to the race camera and keeps them out of reflections", () => {
    const twin = depthTwinOf(wall(), createDepthMaterial());
    const camera = new PerspectiveCamera();
    const reflections = new CubeCamera(0.1, 10, new WebGLCubeRenderTarget(8));
    expect(twin.layers.test(camera.layers)).toBe(false);
    showDepthTwins(camera);
    expect(twin.layers.test(camera.layers)).toBe(true);
    for (const face of reflections.children) expect(twin.layers.test(face.layers)).toBe(false);
  });
});
