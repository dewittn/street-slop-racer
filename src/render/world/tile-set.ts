import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from "three";
import { TILE_PX, TilePainter } from "./tile-painter";

export type TileRecipe = { name: string; grain: number; paint: (painter: TilePainter) => void };
export type TileSet = { texture: DataArrayTexture; count: number; layerOf(name: string): number };

const ANISOTROPY = 8;

export function createTileSet(recipes: readonly TileRecipe[]): TileSet {
  const bytes = new Uint8Array(TILE_PX * TILE_PX * 4 * recipes.length);
  const painter = new TilePainter();
  const layers = new Map<string, number>();
  recipes.forEach(({ name, grain, paint }, layer) => {
    painter.clear("#ffffff", "tinted");
    paint(painter);
    painter.writeTo(bytes, layer, grain);
    layers.set(name, layer);
  });

  const texture = new DataArrayTexture(bytes, TILE_PX, TILE_PX, recipes.length);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = ANISOTROPY;
  texture.needsUpdate = true;
  return { texture, count: recipes.length, layerOf: (name) => layerNamed(layers, name) };
}

function layerNamed(layers: ReadonlyMap<string, number>, name: string): number {
  const layer = layers.get(name);
  if (layer === undefined) throw new Error(`There is no city texture named "${name}".`);
  return layer;
}
