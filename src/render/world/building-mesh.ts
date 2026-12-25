import type { Material, Mesh } from "three";
import type { City, PlacedBuilding } from "../../world/city";
import { planBuilding } from "./building-plan";
import { ChunkGroups, type ChunkLayout } from "./chunk-layout";
import { inBatches, primerOf, showing, type ChunkMaker, type MeshLook, type Show, type Step } from "./chunk-mesh";
import type { Paintings } from "./ground-floor-tiles";
import { look } from "./look";
import { MeshBuilder } from "./mesh-builder";
import { regionOf, type Region } from "./region";
import { RoofMesher } from "./roof-mesher";
import { WallMesher } from "./wall-mesher";

export class BuildingMaker implements ChunkMaker {
  readonly primers: readonly Mesh[];
  readonly #groups: ChunkGroups<PlacedBuilding>;
  readonly #walls: WallMesher;
  readonly #roofs = new RoofMesher();
  readonly #region: Region;
  readonly #look: MeshLook;

  constructor(city: City, layout: ChunkLayout, material: Material, paintings: Paintings) {
    this.#groups = new ChunkGroups(layout, city.buildings, ({ center }) => center);
    this.#walls = new WallMesher(city, paintings);
    this.#region = regionOf(city.area);
    this.#look = { name: "buildings", material, castShadow: true, receiveShadow: true, isSolid: true };
    this.primers = [primerOf(this.#look)];
  }

  stepsFor(key: number, show: Show): Step[] {
    const builder = new MeshBuilder();
    const add = (building: PlacedBuilding) => {
      const plan = planBuilding(building, this.#region);
      this.#walls.addWalls(builder, plan);
      this.#roofs.addRoof(builder, plan, plan.insetM > 0 ? this.#walls.partySides(plan) : []);
    };
    return [...inBatches(this.#groups.at(key), look.stream.buildingsPerStep, add), showing(show, builder, this.#look)];
  }
}
