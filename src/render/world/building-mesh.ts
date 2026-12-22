import type { Material, Mesh } from "three";
import type { City } from "../../world/city";
import { planBuilding } from "./building-plan";
import { ChunkField, type ChunkLayout } from "./chunk-field";
import { RoofMesher } from "./roof-mesher";
import type { TileSet } from "./tile-set";
import { WallMesher } from "./wall-mesher";

export function buildBuildings(city: City, layout: ChunkLayout, material: Material, tiles: TileSet): Mesh[] {
  const field = new ChunkField(layout);
  const walls = new WallMesher(city, tiles);
  const roofs = new RoofMesher(tiles);
  for (const building of city.buildings) {
    const plan = planBuilding(building);
    const mesh = field.at(building.center);
    walls.addWalls(mesh, plan);
    roofs.addRoof(mesh, plan);
  }
  return field.toMeshes("buildings", material, { castShadow: true, receiveShadow: true });
}
