import { Color, MeshBasicMaterial, MeshStandardMaterial, type InstancedMesh, type Object3D } from "three";
import { createRandom, pick } from "../../geo/random";
import type { City, Prop } from "../../world/city";
import { signalColour, type SignalColour } from "../../world/signals";
import type { ChunkLayout } from "./chunk-field";
import { look } from "./look";
import { PropField } from "./prop-field";
import type { ResourceBin } from "./resource-bin";
import { createLampModel, createLensModel, createSignalModel, lensPlaces, type LensPlace } from "./street-furniture";
import { createTreeModels } from "./tree-models";

type Lens = { mesh: InstancedMesh; index: number; colour: SignalColour };
type SignalHead = { prop: Prop; lenses: Lens[]; shown: SignalColour | "dark" | undefined };

const { props: style } = look;
const COLOUR_JITTER = 0.12;

export class PropsView {
  readonly meshes: Object3D[] = [];
  readonly #city: City;
  readonly #field: PropField;
  readonly #heads: SignalHead[];
  readonly #lit = toColours(style.signal.colours);
  readonly #unlit = toColours(style.signal.off);

  constructor(city: City, layout: ChunkLayout, bin: ResourceBin) {
    this.#city = city;
    this.#field = new PropField(layout);
    const solid = bin.keep(new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
    const ofKind = (kind: Prop["kind"]) => city.props.filter((prop) => prop.kind === kind);
    this.#plantTrees(ofKind("tree"), solid);
    this.meshes.push(...this.#field.plant("lamps", ofKind("lamp"), createLampModel(), solid));
    const signals = ofKind("signal");
    this.meshes.push(...this.#field.plant("signals", signals, createSignalModel(city.drivingSide), solid));
    this.#heads = this.#plantLenses(signals, bin);
  }

  update(worldTime: number, broken: ReadonlySet<number>, dt: number): void {
    this.#field.update(broken, dt);
    for (const head of this.#heads) {
      const wanted = broken.has(head.prop.id) ? "dark" : this.#colourOf(head.prop, worldTime);
      if (wanted !== head.shown) this.#show(head, wanted);
    }
  }

  #plantTrees(trees: readonly Prop[], material: MeshStandardMaterial): void {
    const models = createTreeModels(style.trees);
    const groups = models.map<Prop[]>(() => []);
    for (const tree of trees) groups[varietyFor(tree)].push(tree);
    groups.forEach((group, variety) => {
      const meshes = this.#field.plant("trees", group, models[variety], material);
      this.meshes.push(...meshes);
      for (const tree of group) this.#tintLeaves(tree, style.trees[variety].leaves);
    });
  }

  #tintLeaves(tree: Prop, leaves: readonly string[]): void {
    const random = createRandom(tree.id + look.seed);
    const base = new Color(leaves[0]);
    const wanted = new Color(pick(leaves, random));
    const jitter = 1 - COLOUR_JITTER + random() * COLOUR_JITTER * 2;
    const colour = new Color((wanted.r / base.r) * jitter, (wanted.g / base.g) * jitter, (wanted.b / base.b) * jitter);
    for (const { mesh, index } of this.#field.partsOf(tree.id)) mesh.setColorAt(index, colour);
  }

  #plantLenses(signals: readonly Prop[], bin: ResourceBin): SignalHead[] {
    const material = bin.keep(new MeshBasicMaterial({ toneMapped: false }));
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

function varietyFor({ id }: Prop): number {
  let roll = createRandom(id * 31 + look.seed)();
  for (let i = 0; i < style.trees.length; i++) {
    roll -= style.trees[i].share;
    if (roll < 0) return i;
  }
  return 0;
}

function toColours(hexes: Record<SignalColour, string>): Record<SignalColour, Color> {
  return { red: new Color(hexes.red), yellow: new Color(hexes.yellow), green: new Color(hexes.green) };
}
