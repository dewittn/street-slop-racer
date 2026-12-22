import { Color, MeshBasicMaterial, MeshStandardMaterial, type InstancedMesh } from "three";
import { createRandom, pick } from "../../geo/random";
import type { City, Prop } from "../../world/city";
import { signalColour, type SignalColour } from "../../world/signals";
import { ChunkGroups, type ChunkLayout } from "./chunk-layout";
import type { ChunkMaker, Show, Step } from "./chunk-mesh";
import { look } from "./look";
import { PropField, type PropLook } from "./prop-field";
import { regionOf } from "./region";
import type { ResourceBin } from "./resource-bin";
import { createLampModel, createLensModel, createSignalModel, lensPlaces } from "./street-furniture";
import { createLeafMaterial, type LeafMaterial } from "./surface/leaf-material";
import { createLeafPhotos } from "./surface/photo-store";
import type { SurfaceMaterials } from "./surface/surface-material";
import { createTreeModel, type SpeciesName } from "./tree-models";

type Glow = SignalColour | "dark";
type SignalHead = { prop: Prop; lenses: InstancedMesh; first: number; shown: Glow };
type Species = { name: SpeciesName; share: number; wood: PropLook; crown: PropLook };

const { props: style } = look;
const COLOUR_JITTER = 0.12;
const SOLID = { castShadow: true, receiveShadow: true };
const GHOST: Prop = { id: -1, kind: "tree", x: 0, y: 0, z: 0, heading: 0, scale: 0, radius: 0 };

export class PropsMaker implements ChunkMaker {
  readonly primers: readonly InstancedMesh[];
  readonly #city: City;
  readonly #groups: ChunkGroups<Prop>;
  readonly #field = new PropField();
  readonly #heads = new Map<number, SignalHead[]>();
  readonly #leaves: LeafMaterial;
  readonly #species: readonly Species[];
  readonly #lamp: PropLook;
  readonly #signal: PropLook;
  readonly #lens: PropLook;
  readonly #lensColours: readonly SignalColour[];
  readonly #lit = toColours(style.signal.colours, style.signal.glow);
  readonly #unlit = toColours(style.signal.off);

  constructor(city: City, layout: ChunkLayout, surfaces: SurfaceMaterials, bin: ResourceBin) {
    this.#city = city;
    this.#groups = new ChunkGroups(layout, city.props, (prop) => prop);
    const photos = createLeafPhotos();
    for (const photo of [photos.colours, photos.relief]) bin.keep(photo);
    this.#leaves = createLeafMaterial(photos);
    this.#species = this.#growSpecies(bin.keep(surfaces.create("bark")));
    const metal = { ...SOLID, material: bin.keep(new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })) };
    this.#lamp = { ...metal, name: "lamps", geometry: createLampModel() };
    this.#signal = { ...metal, name: "signals", geometry: createSignalModel(city.drivingSide) };
    const places = lensPlaces(city.drivingSide);
    const locals = places.map(({ matrix }) => matrix);
    this.#lens = { name: "signal-lenses", geometry: createLensModel(), material: bin.keep(new MeshBasicMaterial()), locals };
    this.#lensColours = places.map(({ colour }) => colour);
    this.primers = this.#prime(bin);
  }

  stepsFor(key: number, show: Show): Step[] {
    const props = this.#groups.at(key);
    const trees = props.filter(({ kind }) => kind === "tree").map((tree) => ({ tree, species: this.#speciesOf(tree) }));
    const lamps = props.filter(({ kind }) => kind === "lamp");
    const signals = props.filter(({ kind }) => kind === "signal");
    const steps = this.#species.flatMap((species): Step[] => {
      const group = trees.filter((planted) => planted.species === species).map(({ tree }) => tree);
      if (group.length === 0) return [];
      return [() => show(this.#field.plant(species.wood, group)), () => show(this.#plantCrowns(species, group))];
    });
    if (lamps.length > 0) steps.push(() => show(this.#field.plant(this.#lamp, lamps)));
    if (signals.length > 0) {
      steps.push(() => show(this.#field.plant(this.#signal, signals)));
      steps.push(() => show(this.#plantLenses(key, signals)));
    }
    return steps;
  }

  drop(key: number): void {
    this.#field.uproot(this.#groups.at(key));
    this.#heads.delete(key);
  }

  update(worldTime: number, broken: ReadonlySet<number>, dt: number): void {
    this.#field.update(broken, dt);
    this.#leaves.sway(dt);
    for (const heads of this.#heads.values()) {
      for (const head of heads) {
        const wanted = broken.has(head.prop.id) ? "dark" : this.#glowOf(head.prop, worldTime);
        if (wanted !== head.shown) this.#light(head, wanted);
      }
    }
  }

  #growSpecies(bark: MeshStandardMaterial): Species[] {
    const shares = Object.entries(regionOf(this.#city.area).trees) as [SpeciesName, number][];
    return shares.map(([name, share]) => {
      const { wood, leaves } = createTreeModel(name);
      return {
        name,
        share,
        wood: { ...SOLID, name: "tree-wood", geometry: wood, material: bark },
        crown: { ...SOLID, name: "tree-leaves", geometry: leaves, material: this.#leaves.material },
      };
    });
  }

  #prime(bin: ResourceBin): InstancedMesh[] {
    const solid = [...this.#species.map(({ wood }) => wood), this.#lamp, this.#signal].map((part) => this.#field.plant(part, [GHOST]));
    const primers = [...solid, ...this.#species.map((species) => this.#plantCrowns(species, [GHOST])), this.#plantLenses(GHOST.id, [GHOST])];
    this.#field.uproot([GHOST]);
    this.#heads.delete(GHOST.id);
    for (const primer of primers) {
      primer.frustumCulled = false;
      bin.keepTree(primer);
    }
    return primers;
  }

  #speciesOf({ id }: Prop): Species {
    let roll = createRandom(id * 31 + look.seed)();
    const found = this.#species.find(({ share }) => (roll -= share) < 0);
    return found ?? this.#species[0];
  }

  #plantCrowns({ name, crown }: Species, trees: readonly Prop[]): InstancedMesh {
    const mesh = this.#field.plant(crown, trees);
    mesh.userData.isCutout = true;
    const colour = new Color();
    trees.forEach(({ id }, i) => {
      const random = createRandom(id + look.seed);
      colour.set(pick(style.species[name].leafTints, random)).multiplyScalar(1 - COLOUR_JITTER + random() * COLOUR_JITTER * 2);
      mesh.setColorAt(i, colour);
    });
    return mesh;
  }

  #plantLenses(key: number, signals: readonly Prop[]): InstancedMesh {
    const lenses = this.#field.plant(this.#lens, signals);
    const heads = signals.map((prop, i): SignalHead => ({ prop, lenses, first: i * this.#lensColours.length, shown: "dark" }));
    for (const head of heads) this.#light(head, "dark");
    this.#heads.set(key, heads);
    return lenses;
  }

  #glowOf({ signal }: Prop, worldTime: number): Glow {
    const junction = signal && this.#city.signals.junctions.get(signal.nodeId);
    return junction ? signalColour(junction, signal.phase, worldTime) : "dark";
  }

  #light(head: SignalHead, wanted: Glow): void {
    head.shown = wanted;
    this.#lensColours.forEach((colour, i) => {
      head.lenses.setColorAt(head.first + i, colour === wanted ? this.#lit[colour] : this.#unlit[colour]);
    });
    if (head.lenses.instanceColor) head.lenses.instanceColor.needsUpdate = true;
  }
}

function toColours(hexes: Record<SignalColour, string>, glow = 1): Record<SignalColour, Color> {
  const shine = (hex: string) => new Color(hex).multiplyScalar(glow);
  return { red: shine(hexes.red), yellow: shine(hexes.yellow), green: shine(hexes.green) };
}
