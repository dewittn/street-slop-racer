import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RepeatWrapping, RGBAFormat, ShapeUtils, Vector2, type Mesh } from "three";
import type { City } from "../../world/city";
import { meshFrom } from "./chunk-field";
import { look } from "./look";
import { MeshBuilder } from "./mesh-builder";
import { layeredNoise } from "./noise";
import type { ResourceBin } from "./resource-bin";
import { addSkySheen } from "./tiled-material";

export type Water = { meshes: Mesh[]; flow(dt: number): void };

const { water: style } = look;
const RIPPLE_PX = 256;
const RIPPLE_CELLS = 12;
const RIPPLE_STRENGTH = 2.6;
const NORMAL_SCALE = 0.55;

export function buildWater(city: City, bin: ResourceBin): Water {
  const ripples = bin.keep(createRipples());
  const material = bin.keep(
    new MeshStandardMaterial({ color: new Color(style.colour), roughness: 0.16, metalness: 0, normalMap: ripples }),
  );
  material.normalScale.set(NORMAL_SCALE, NORMAL_SCALE);
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", "float skyGloss = 1.0;");
    addSkySheen(shader, 0.06, 0.3);
  };

  const meshes = [...city.waterLevels].map(([surface, level]) => {
    const builder = new MeshBuilder();
    const [contour, ...holes] = [surface.ring, ...surface.holes].map((ring) => ring.map(({ x, z }) => new Vector2(x, z)));
    const points = [contour, ...holes].flat();
    const vertices = points.map(({ x, y }) => builder.vertex(x, level, y, x / style.rippleM, y / style.rippleM));
    for (const [a, b, c] of ShapeUtils.triangulateShape(contour, holes)) {
      const isUp = (points[b].y - points[a].y) * (points[c].x - points[a].x) > (points[b].x - points[a].x) * (points[c].y - points[a].y);
      builder.triangle(vertices[a], vertices[isUp ? b : c], vertices[isUp ? c : b]);
    }
    return meshFrom(builder, "water", material, { receiveShadow: true });
  });
  if (city.landscape.hasCoastline) meshes.push(seaMesh(city.ground.terrain.seaLevel, material));

  const [flowX, flowZ] = style.flowPerSecond;
  const flow = (dt: number) => {
    ripples.offset.x = (ripples.offset.x + flowX * dt) % 1;
    ripples.offset.y = (ripples.offset.y + flowZ * dt) % 1;
  };
  return { meshes, flow };
}

function seaMesh(level: number, material: MeshStandardMaterial): Mesh {
  const builder = new MeshBuilder();
  const reach = style.seaReachM;
  const tile = reach / style.rippleM;
  const corner = (x: number, z: number) => builder.vertex(x * reach, level, z * reach, x * tile, z * tile);
  builder.quad(corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1));
  return meshFrom(builder, "sea", material, { receiveShadow: true });
}

function createRipples(): DataTexture {
  const bytes = new Uint8Array(RIPPLE_PX * RIPPLE_PX * 4);
  const heights = new Float32Array(RIPPLE_PX * RIPPLE_PX);
  const scale = RIPPLE_CELLS / RIPPLE_PX;
  for (let i = 0; i < heights.length; i++) {
    heights[i] = layeredNoise((i % RIPPLE_PX) * scale, Math.floor(i / RIPPLE_PX) * scale, 3, RIPPLE_CELLS);
  }
  const at = (x: number, y: number) => heights[((y + RIPPLE_PX) % RIPPLE_PX) * RIPPLE_PX + ((x + RIPPLE_PX) % RIPPLE_PX)];
  for (let y = 0; y < RIPPLE_PX; y++) {
    for (let x = 0; x < RIPPLE_PX; x++) {
      const slopeX = (at(x - 1, y) - at(x + 1, y)) * RIPPLE_STRENGTH;
      const slopeY = (at(x, y - 1) - at(x, y + 1)) * RIPPLE_STRENGTH;
      const length = Math.hypot(slopeX, slopeY, 1);
      bytes.set([(slopeX / length + 1) * 127.5, (slopeY / length + 1) * 127.5, (1 / length + 1) * 127.5, 255], (y * RIPPLE_PX + x) * 4);
    }
  }
  const texture = new DataTexture(bytes, RIPPLE_PX, RIPPLE_PX, RGBAFormat);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
