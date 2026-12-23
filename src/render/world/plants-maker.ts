import type { InstancedMesh, Object3D } from "three";
import type { Point } from "../../geo/projection";
import { createRandom } from "../../geo/random";
import type { City, Habitat, Prop } from "../../world/city";
import type { ChunkLayout } from "./chunk-layout";
import type { ChunkMaker, MeshLook, Show, Step } from "./chunk-mesh";
import { look } from "./look";
import { PropField } from "./prop-field";
import { regionOf } from "./region";
import type { ResourceBin } from "./resource-bin";
import { createLeafMaterial, leafTint, type LeafMaterial } from "./surface/leaf-material";
import { createLeafPhotos } from "./surface/photo-store";
import type { SurfaceMaterials } from "./surface/surface-material";
import type { CityLights } from "../lights/city-lights";
import { createTreeModel, type SpeciesName, type TreeModel } from "./tree-models";

type Species = { name: SpeciesName; model: TreeModel };
type Trees = { wood: InstancedMesh; crown: InstancedMesh; model: TreeModel };
type Stand = { gap: number; trees: Trees[] };

const { props: style } = look;
const SOLID = { castShadow: true, receiveShadow: true };
const GHOST: Prop = { id: -1, kind: "tree", x: 0, y: 0, z: 0, heading: 0, scale: 0, radius: 0 };

export class PlantsMaker implements ChunkMaker {
  readonly primers: readonly Object3D[];
  readonly reachM = style.foliage.treesReachM;
  readonly leaves: MeshLook;
  readonly #city: City;
  readonly #layout: ChunkLayout;
  readonly #field = new PropField();
  readonly #stands = new Map<number, Stand>();
  readonly #foliage: LeafMaterial;
  readonly #wood: MeshLook;
  readonly #species: readonly Species[];
  readonly #shares: Record<Habitat, number[]>;

  constructor(city: City, layout: ChunkLayout, surfaces: SurfaceMaterials, lights: CityLights, bin: ResourceBin) {
    this.#city = city;
    this.#layout = layout;
    const photos = createLeafPhotos();
    for (const photo of [photos.colours, photos.relief]) bin.keep(photo);
    this.#foliage = createLeafMaterial(photos, lights);
    this.#wood = { ...SOLID, name: "tree-wood", material: bin.keep(surfaces.create("bark")) };
    this.leaves = { ...SOLID, name: "tree-leaves", material: bin.keep(this.#foliage.material) };
    const shares = Object.entries(regionOf(city.area).trees) as [SpeciesName, number][];
    this.#species = shares.map(([name]) => ({ name, model: createTreeModel(name) }));
    this.#shares = sharesByHabitat(shares);
    this.primers = this.#prime(bin);
  }

  stepsFor(key: number, show: Show): Step[] {
    const box = this.#layout.boxOf(key);
    const stand: Stand = { gap: 0, trees: [] };
    const groups = new Map<Species, Prop[]>(this.#species.map((species) => [species, []]));
    this.#stands.set(key, stand);
    return [
      ...this.#city.props.growingSteps(box),
      () => {
        for (const tree of this.#city.props.treesWithin(box)) groups.get(this.#speciesOf(tree))?.push(tree);
      },
      ...this.#species.map((species) => () => this.#plantTrees(key, species, groups.get(species) ?? [], stand).forEach(show)),
    ];
  }

  drop(key: number): void {
    this.#field.uproot(key);
    this.#stands.delete(key);
  }

  update(viewer: Point, broken: ReadonlySet<number>, dt: number): void {
    this.#field.update(broken, dt);
    this.#foliage.sway(dt);
    for (const [key, stand] of this.#stands) {
      stand.gap = this.#layout.gapTo(key, viewer);
      fitDetail(stand);
    }
  }

  #plantTrees(key: number, { name, model }: Species, trees: readonly Prop[], stand: Stand): InstancedMesh[] {
    if (trees.length === 0) return [];
    const looks = [{ ...this.#wood, geometry: model.wood.near }, { ...this.leaves, geometry: model.leaves.near }];
    const [wood, crown] = this.#field.plant(key, looks, trees);
    crown.userData.isCutout = true;
    trees.forEach(({ id }, i) => crown.setColorAt(i, leafTint(style.species[name].leafTints, id)));
    stand.trees.push({ wood, crown, model });
    fitDetail(stand);
    return [wood, crown];
  }

  #prime(bin: ResourceBin): Object3D[] {
    const stand: Stand = { gap: 0, trees: [] };
    const primers = this.#species.flatMap((species) => this.#plantTrees(GHOST.id, species, [GHOST], stand));
    this.#field.uproot(GHOST.id);
    for (const { model } of this.#species) {
      for (const { near, far } of [model.wood, model.leaves]) for (const geometry of [near, far]) bin.keep(geometry);
    }
    for (const primer of primers) {
      primer.frustumCulled = false;
      bin.keepTree(primer);
    }
    return primers;
  }

  #speciesOf({ id, habitat = "park" }: Prop): Species {
    let roll = createRandom(id * 31 + look.seed)();
    const found = this.#shares[habitat].findIndex((share) => (roll -= share) < 0);
    return this.#species[Math.max(0, found)];
  }
}

function fitDetail({ gap, trees }: Stand): void {
  const { farToM, farMarginM, trunksToM, hiddenToM } = style.foliage;
  const isNear = gap <= farToM + farMarginM;
  for (const { wood, crown, model } of trees) {
    wood.geometry = isNear ? model.wood.near : model.wood.far;
    wood.visible = gap <= trunksToM;
    crown.visible = gap <= hiddenToM;
    wood.castShadow = isNear;
    crown.castShadow = isNear;
    crown.geometry = isNear ? model.leaves.near : model.leaves.far;
  }
}

function sharesByHabitat(regional: readonly [SpeciesName, number][]): Record<Habitat, number[]> {
  const sharesIn = (habitat: Habitat) => {
    const weights = regional.map(([name, share]) => share * style.habitats[habitat][name]);
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    return weights.map((weight) => weight / total);
  };
  return { street: sharesIn("street"), yard: sharesIn("yard"), park: sharesIn("park"), wood: sharesIn("wood") };
}
