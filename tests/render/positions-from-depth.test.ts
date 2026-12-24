import { describe, expect, test } from "bun:test";
import { DepthTexture, PerspectiveCamera, Texture, type IUniform, type ShaderMaterial, type WebGLRenderer } from "three";
import type { Fullscreen } from "../../src/render/race/picture/fullscreen";
import { DepthView } from "../../src/render/race/picture/depth-view";
import { Occlusion } from "../../src/render/race/picture/occlusion";
import { WetStreets } from "../../src/render/race/picture/wet-streets";

type Uniforms = Record<string, IUniform>;

function screenThatKeeps(drawn: Uniforms[]): Fullscreen {
  const material = (_shader: string, uniforms: Uniforms) => ({ uniforms }) as unknown as ShaderMaterial;
  return { material, draw: (_renderer: WebGLRenderer, { uniforms }: ShaderMaterial) => void drawn.push(uniforms) } as unknown as Fullscreen;
}

const depthMap = new DepthTexture(1, 1);
const exposed = new Texture();
const camera = new PerspectiveCamera(90, 2, 0.5, 800);
const renderer = undefined as unknown as WebGLRenderer;

describe.each([
  ["contact shade", (screen: Fullscreen, view: DepthView) => new Occlusion(screen, view)],
  ["wet streets", (screen: Fullscreen, view: DepthView) => new WetStreets(screen, view, exposed, [0, 0, 0])],
] as const)("%s", (_name, create) => {
  test("finds positions with the lens and the size of the picture", () => {
    const drawn: Uniforms[] = [];
    const view = new DepthView(depthMap);
    const pass = create(screenThatKeeps(drawn), view);
    view.resize(400, 200);
    view.aim(camera);
    pass.draw(renderer, camera);
    const passes = drawn.filter((uniforms) => "depthMap" in uniforms);
    expect(passes.length).toBeGreaterThan(0);
    for (const { depthMap: depth, lens, range, texel } of passes) {
      expect(depth.value).toBe(depthMap);
      expect(lens.value.x).toBeCloseTo(2);
      expect(lens.value.y).toBeCloseTo(1);
      expect(range.value.toArray()).toEqual([0.5, 800]);
      expect(texel.value.toArray()).toEqual([1 / 400, 1 / 200]);
    }
    expect(pass.texture).toBeInstanceOf(Texture);
  });
});
