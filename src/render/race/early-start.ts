import type { WebGLRenderer } from "three";

type Shadowed = Pick<WebGLRenderer, "shadowMap" | "getContext">;

export function startShadowsEarly(renderer: Shadowed): void {
  const { shadowMap } = renderer;
  const draw = shadowMap.render;
  shadowMap.render = (...scene) => {
    draw.apply(shadowMap, scene);
    if (shadowMap.autoUpdate) renderer.getContext().flush();
  };
}
