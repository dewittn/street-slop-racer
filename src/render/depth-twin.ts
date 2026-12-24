import { Mesh, MeshBasicMaterial, type Camera, type Material } from "three";
import { SOLID_ORDER } from "./draw-order";

const DEPTH_LAYER = 1;

export function createDepthMaterial(): MeshBasicMaterial {
  const justBehind = { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
  return new MeshBasicMaterial({ colorWrite: false, fog: false, ...justBehind });
}

export function depthTwinOf({ name, geometry }: Mesh, material: Material): Mesh {
  const twin = new Mesh(geometry, material);
  twin.name = `${name}-depth`;
  twin.matrixAutoUpdate = false;
  twin.renderOrder = SOLID_ORDER.depthTwins;
  twin.layers.set(DEPTH_LAYER);
  return twin;
}

export function showDepthTwins(camera: Camera): void {
  camera.layers.enable(DEPTH_LAYER);
}
