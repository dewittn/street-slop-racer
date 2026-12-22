import type { Material, Mesh } from "three";
import type { City } from "../../world/city";
import { planBuilding } from "./building-plan";
import { ChunkField, type ChunkLayout } from "./chunk-field";
import type { Paintings } from "./ground-floor-tiles";
import { regionOf } from "./region";
import { RoofMesher } from "./roof-mesher";
import { WallMesher } from "./wall-mesher";

export function buildBuildings(city: City, layout: ChunkLayout, material: Material, paintings: Paintings): Mesh[] {
  const field = new ChunkField(layout);
  const walls = new WallMesher(city, paintings);
  const roofs = new RoofMesher();
  const region = regionOf(city.area);
  for (const building of city.buildings) {
    const plan = planBuilding(building, region);
    const mesh = field.at(building.center);
    walls.addWalls(mesh, plan);
    roofs.addRoof(mesh, plan);
  }
  return field.toMeshes("buildings", material, { castShadow: true, receiveShadow: true });
}
