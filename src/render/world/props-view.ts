import { Color, MeshBasicMaterial, MeshStandardMaterial, type InstancedMesh, type Object3D } from "three";
import { createRandom, pick } from "../../geo/random";
import type { City, Prop } from "../../world/city";
import { signalColour, type SignalColour } from "../../world/signals";
import type { ChunkLayout } from "./chunk-field";
import { look } from "./look";
import { PropField } from "./prop-field";
import type { ResourceBin } from "./resource-bin";
import { createLampModel, createLensModel, createSignalModel, lensPlaces, type LensPlace } from "./street-furniture";
import { regionOf } from "./region";
import { createLeafMaterial, type LeafMaterial } from "./surface/leaf-material";
import { createLeafPhotos } from "./surface/photo-store";
import type { SurfaceMaterials } from "./surface/surface-material";
import { createTreeModel, type SpeciesName } from "./tree-models";

type Lens = { mesh: InstancedMesh; index: number; colour: SignalColour };
type SignalHead = { prop: Prop; lenses: Lens[]; shown: SignalColour | "dark" | undefined };

const { props: style } = look;
const COLOUR_JITTER = 0.12;

export class PropsView {
  readonly meshes: Object3D[] = [];
  readonly #city: City;
  readonly #field: PropField;
  readonly #heads: SignalHead[];
  readonly #leaves: LeafMaterial;
  readonly #lit = toColours(style.signal.colours, style.signal.glow);
  readonly #unlit = toColours(style.signal.off);

  constructor(city: City, layout: ChunkLayout, surfaces: SurfaceMaterials, bin: ResourceBin) {
    this.#city = city;
    this.#field = new PropField(layout);
    const solid = bin.keep(new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
    const ofKind = (kind: Prop["kind"]) => city.props.filter((prop) => prop.kind === kind);
    const photos = createLeafPhotos();
    for (const photo of [photos.colours, photos.relief]) bin.keep(photo);
    this.#leaves = createLeafMaterial(photos);
    this.#plantTrees(ofKind("tree"), bin.keep(surfaces.create("bark")));
    this.meshes.push(...this.#field.plant("lamps", ofKind("lamp"), createLampModel(), solid));
    const signals = ofKind("signal");
    this.meshes.push(...this.#field.plant("signals", signals, createSignalModel(city.drivingSide), solid));
    this.#heads = this.#plantLenses(signals, bin);
  }

  update(worldTime: number, broken: ReadonlySet<number>, dt: number): void {
    this.#field.update(broken, dt);
    this.#leaves.sway(dt);
    for (const head of this.#heads) {
      const wanted = broken.has(head.prop.id) ? "dark" : this.#colourOf(head.prop, worldTime);
      if (wanted !== head.shown) this.#show(head, wanted);
    }
  }

  #plantTrees(trees: readonly Prop[], bark: MeshStandardMaterial): void {
    const shares = Object.entries(regionOf(this.#city.area).trees) as [SpeciesName, number][];
    const groups = new Map<SpeciesName, Prop[]>(shares.map(([name]) => [name, []]));
    for (const tree of trees) groups.get(speciesFor(tree, shares))?.push(tree);
    for (const [name, group] of groups) {
      if (group.length === 0) continue;
      const { wood, leaves } = createTreeModel(name);
      this.meshes.push(...this.#field.plant("tree-wood", group, wood, bark));
      const crowns = this.#field.plant("tree-leaves", group, leaves, this.#leaves.material);
      for (const crown of crowns) crown.userData.isCutout = true;
      this.meshes.push(...crowns);
      this.#tintLeaves(group, new Set(crowns), style.species[name].leafTints);
    }
  }

  #tintLeaves(trees: readonly Prop[], crowns: ReadonlySet<InstancedMesh>, tints: readonly string[]): void {
    const colour = new Color();
    for (const tree of trees) {
      const random = createRandom(tree.id + look.seed);
      colour.set(pick(tints, random)).multiplyScalar(1 - COLOUR_JITTER + random() * COLOUR_JITTER * 2);
      for (const { mesh, index } of this.#field.partsOf(tree.id)) {
        if (crowns.has(mesh)) mesh.setColorAt(index, colour);
      }
    }
  }

  #plantLenses(signals: readonly Prop[], bin: ResourceBin): SignalHead[] {
    const material = bin.keep(new MeshBasicMaterial());
    const places: LensPlace[] = lensPlaces(this.#city.drivingSide);
    const locals = places.map(({ matrix }) => matrix);
    const meshes = this.#field.plant("signal-lenses", signals, createLensModel(), material, locals);
    for (const mesh of meshes) {
      mesh.castShadow = false;
      mesh.receiveShadow = false;
    }
    this.meshes.push(...meshes);
    const lensMeshes = new Set(meshes);
    return signals.map((prop) => {
      const parts = this.#field.partsOf(prop.id).filter(({ mesh }) => lensMeshes.has(mesh));
      return { prop, shown: undefined, lenses: parts.map(({ mesh, index }, i) => ({ mesh, index, colour: places[i].colour })) };
    });
  }

  #colourOf({ signal }: Prop, worldTime: number): SignalColour | "dark" {
    const junction = signal && this.#city.signals.junctions.get(signal.nodeId);
    return junction ? signalColour(junction, signal.phase, worldTime) : "dark";
  }

  #show(head: SignalHead, wanted: SignalColour | "dark"): void {
    head.shown = wanted;
    for (const { mesh, index, colour } of head.lenses) {
      mesh.setColorAt(index, colour === wanted ? this.#lit[colour] : this.#unlit[colour]);
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}

function speciesFor({ id }: Prop, shares: readonly [SpeciesName, number][]): SpeciesName {
  let roll = createRandom(id * 31 + look.seed)();
  for (const [name, share] of shares) {
    roll -= share;
    if (roll < 0) return name;
  }
  return shares[0][0];
}

function toColours(hexes: Record<SignalColour, string>, glow = 1): Record<SignalColour, Color> {
  const shine = (hex: string) => new Color(hex).multiplyScalar(glow);
  return { red: shine(hexes.red), yellow: shine(hexes.yellow), green: shine(hexes.green) };
}
