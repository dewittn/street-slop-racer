import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RepeatWrapping, RGBAFormat, ShapeUtils, Vector2, type Mesh } from "three";
import type { City } from "../../world/city";
import type { Terrain } from "../../world/terrain";
import { meshFrom } from "./chunk-mesh";
import { look } from "./look";
import { MeshBuilder } from "./mesh-builder";
import { layeredNoise } from "../../geo/noise";
import type { CityLights } from "../lights/city-lights";
import { changeShader } from "../shader-text";
import type { ResourceBin } from "./resource-bin";

export type Water = { meshes: Mesh[]; flow(dt: number): void };

const { water: style } = look;
const RIPPLE_PX = 256;
const RIPPLE_CELLS = 12;
const RIPPLE_STRENGTH = 2.6;
const NORMAL_SCALE = 0.3;
const CROSSED_RIPPLES = `vec3 swell = texture2D( normalMap, vNormalMapUv.yx * 0.23 + vNormalMapUv * 0.11 ).xyz * 2.0 - 1.0;
vec3 chop = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
vec3 glint = texture2D( normalMap, vNormalMapUv * 3.7 - vNormalMapUv.yx * 0.6 ).xyz * 2.0 - 1.0;
vec3 ripple = vec3( ( swell.xy + chop.xy * 0.7 + glint.xy * 0.5 ) * normalScale, 1.0 );
normal = normalize( tbn * ripple );`;

export function buildWater(city: City, lights: CityLights, bin: ResourceBin): Water {
  const ripples = bin.keep(createRipples());
  const material = bin.keep(
    new MeshStandardMaterial({ color: new Color(style.colour), roughness: style.roughness, metalness: 0, normalMap: ripples }),
  );
  material.normalScale.set(NORMAL_SCALE, NORMAL_SCALE);
  material.onBeforeCompile = (shader) => changeShader(shader, { fragment: { "#include <normal_fragment_maps>": CROSSED_RIPPLES } });

  lights.illuminate(material);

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
  if (city.landscape.hasCoastline) meshes.push(seaMesh(city.ground.terrain, material));

  const [flowX, flowZ] = style.flowPerSecond;
  const flow = (dt: number) => {
    ripples.offset.x = (ripples.offset.x + flowX * dt) % 1;
    ripples.offset.y = (ripples.offset.y + flowZ * dt) % 1;
  };
  return { meshes, flow };
}

function seaMesh({ seaLevel, shape }: Terrain, material: MeshStandardMaterial): Mesh {
  const builder = new MeshBuilder();
  const reach = shape.half + style.seaBeyondM;
  const tile = reach / style.rippleM;
  const corner = (x: number, z: number) => builder.vertex(x * reach, seaLevel, z * reach, x * tile, z * tile);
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
