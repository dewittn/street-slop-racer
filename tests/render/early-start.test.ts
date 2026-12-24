import { describe, expect, test } from "bun:test";
import { PerspectiveCamera, Scene, type WebGLRenderer } from "three";
import { startShadowsEarly } from "../../src/render/race/early-start";

const [scene, camera] = [new Scene(), new PerspectiveCamera()];

function fakeRenderer(autoUpdate: boolean) {
  const calls: string[] = [];
  const shadowMap = { autoUpdate, render: (...given: unknown[]) => void calls.push(`shadows of ${given.length}`) };
  const context = { flush: () => void calls.push("flush") };
  const renderer = { shadowMap, getContext: () => context } as unknown as WebGLRenderer;
  return { renderer, calls };
}

describe("startShadowsEarly", () => {
  test("hands the shadow map to the graphics chip as soon as it's drawn", () => {
    const { renderer, calls } = fakeRenderer(true);
    startShadowsEarly(renderer);
    renderer.shadowMap.render([], scene, camera);
    expect(calls).toEqual(["shadows of 3", "flush"]);
  });

  test("hands over nothing when the shadow map isn't redrawn", () => {
    const { renderer, calls } = fakeRenderer(false);
    startShadowsEarly(renderer);
    renderer.shadowMap.render([], scene, camera);
    expect(calls).toEqual(["shadows of 3"]);
  });
});
