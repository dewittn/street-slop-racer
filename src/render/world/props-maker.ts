import { Color, MeshBasicMaterial, MeshStandardMaterial, type InstancedMesh } from "three";
import type { City, Prop } from "../../world/city";
import { signalColour, type SignalColour } from "../../world/signals";
import type { ChunkLayout } from "./chunk-layout";
import type { ChunkMaker, Show, Step } from "./chunk-mesh";
import { look } from "./look";
import { PropField, type PropLook } from "./prop-field";
import type { ResourceBin } from "./resource-bin";
import { createLampModel, createLensModel, createSignalModel, lensPlaces } from "./street-furniture";

type Glow = SignalColour | "dark";
type SignalHead = { prop: Prop; lenses: InstancedMesh; first: number; shown: Glow };

const { props: style } = look;
const SOLID = { castShadow: true, receiveShadow: true };
const GHOST: Prop = { id: -1, kind: "lamp", x: 0, y: 0, z: 0, heading: 0, scale: 0, radius: 0 };

export class PropsMaker implements ChunkMaker {
  readonly primers: readonly InstancedMesh[];
  readonly #city: City;
  readonly #layout: ChunkLayout;
  readonly #field = new PropField();
  readonly #heads = new Map<number, SignalHead[]>();
  readonly #lamp: PropLook;
  readonly #signal: PropLook;
  readonly #lens: PropLook;
  readonly #lensColours: readonly SignalColour[];
  readonly #lit = toColours(style.signal.colours, style.signal.glow);
  readonly #unlit = toColours(style.signal.off);

  constructor(city: City, layout: ChunkLayout, bin: ResourceBin) {
    this.#city = city;
    this.#layout = layout;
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
    const props = this.#city.props.fixturesWithin(this.#layout.boxOf(key));
    const lamps = props.filter(({ kind }) => kind === "lamp");
    const signals = props.filter(({ kind }) => kind === "signal");
    const steps: Step[] = [];
    if (lamps.length > 0) steps.push(() => this.#field.plant(key, [this.#lamp], lamps).forEach(show));
    if (signals.length > 0) {
      steps.push(() => this.#field.plant(key, [this.#signal], signals).forEach(show));
      steps.push(() => show(this.#plantLenses(key, signals)));
    }
    return steps;
  }

  drop(key: number): void {
    this.#field.uproot(key);
    this.#heads.delete(key);
  }

  update(worldTime: number, broken: ReadonlySet<number>, dt: number): void {
    this.#field.update(broken, dt);
    for (const heads of this.#heads.values()) {
      for (const head of heads) {
        const wanted = broken.has(head.prop.id) ? "dark" : this.#glowOf(head.prop, worldTime);
        if (wanted !== head.shown) this.#light(head, wanted);
      }
    }
  }

  #prime(bin: ResourceBin): InstancedMesh[] {
    const solid = [this.#lamp, this.#signal].flatMap((part) => this.#field.plant(GHOST.id, [part], [GHOST]));
    const primers = [...solid, this.#plantLenses(GHOST.id, [GHOST])];
    this.#field.uproot(GHOST.id);
    this.#heads.delete(GHOST.id);
    for (const primer of primers) {
      primer.frustumCulled = false;
      bin.keepTree(primer);
    }
    return primers;
  }

  #plantLenses(key: number, signals: readonly Prop[]): InstancedMesh {
    const [lenses] = this.#field.plant(key, [this.#lens], signals);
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
