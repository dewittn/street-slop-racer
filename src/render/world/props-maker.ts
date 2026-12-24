import { Color, MeshBasicMaterial, MeshStandardMaterial, type InstancedMesh } from "three";
import type { City, Prop } from "../../world/city";
import { signalColour, type SignalColour } from "../../world/signals";
import { SEE_THROUGH_ORDER } from "../draw-order";
import settings from "../../../config/city-lights.json";
import type { CityLights } from "../lights/city-lights";
import { createGlowMaterial, createGlowQuad, setGlow } from "../lights/glow-sprite";
import type { LampSpot } from "../lights/lamp-grid";
import type { LightsLook } from "../mood";
import type { ChunkLayout } from "./chunk-layout";
import type { ChunkMaker, Show, Step } from "./chunk-mesh";
import { LAMP_HEAD, lampSpotOf } from "./lamp-spots";
import { look } from "./look";
import { PropField, type PropLook } from "./prop-field";
import type { ResourceBin } from "./resource-bin";
import { createLampModel, createLensModel, createSignalModel, lensPlaces } from "./street-furniture";

type Glow = SignalColour | "dark";
type SignalHead = { prop: Prop; lenses: InstancedMesh; first: number; shown: Glow };

const { props: style } = look;
const SOLID = { castShadow: true, receiveShadow: true };
const DARK_GLOW = { sizeM: 0, leastAngle: 0, power: 0 };
const LENS_GLOW_AHEAD_M = 0.06;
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
  readonly #lampGlow: PropLook;
  readonly #lensGlow: PropLook;
  readonly #glows = {
    lamp: createGlowMaterial(DARK_GLOW, { place: LAMP_HEAD }),
    lens: createGlowMaterial(DARK_GLOW, { place: [0, 0, LENS_GLOW_AHEAD_M], isOneSided: true }),
  };
  readonly #lights: CityLights;
  readonly #spots = new Map<number, Map<number, LampSpot>>();
  #dark: ReadonlySet<number> = new Set();
  readonly #lampTones = settings.lampTones.map((hex) => new Color(hex));
  readonly #lensColours: readonly SignalColour[];
  readonly #lit = toColours(style.signal.colours, style.signal.glow);
  readonly #unlit = toColours(style.signal.off);

  constructor(city: City, layout: ChunkLayout, lights: CityLights, bin: ResourceBin) {
    this.#city = city;
    this.#lights = lights;
    this.#layout = layout;
    const metal = { ...SOLID, material: bin.keep(lights.illuminate(new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }))) };
    this.#lamp = { ...metal, name: "lamps", geometry: createLampModel() };
    this.#signal = { ...metal, name: "signals", geometry: createSignalModel(city.drivingSide) };
    const places = lensPlaces(city.drivingSide);
    const locals = places.map(({ matrix }) => matrix);
    this.#lens = { name: "signal-lenses", geometry: createLensModel(), material: bin.keep(new MeshBasicMaterial()), locals };
    this.#lampGlow = { name: "lamp-glows", geometry: createGlowQuad(LAMP_HEAD), material: bin.keep(this.#glows.lamp), renderOrder: SEE_THROUGH_ORDER.glows };
    this.#lensGlow = { name: "signal-glows", geometry: createGlowQuad(), material: bin.keep(this.#glows.lens), renderOrder: SEE_THROUGH_ORDER.glows, locals };
    this.#lensColours = places.map(({ colour }) => colour);
    this.primers = this.#prime(bin);
  }

  stepsFor(key: number, show: Show): Step[] {
    const props = this.#city.props.fixturesWithin(this.#layout.boxOf(key));
    const lamps = props.filter(({ kind }) => kind === "lamp");
    const signals = props.filter(({ kind }) => kind === "signal");
    const steps: Step[] = [];
    if (lamps.length > 0) steps.push(() => this.#plantLamps(key, lamps).forEach(show));
    if (signals.length > 0) {
      steps.push(() => this.#field.plant(key, [this.#signal], signals).forEach(show));
      steps.push(() => this.#plantLenses(key, signals).forEach(show));
    }
    return steps;
  }

  drop(key: number): void {
    this.#field.uproot(key);
    this.#heads.delete(key);
    this.#lights.grid.remove([...(this.#spots.get(key)?.values() ?? [])]);
    this.#spots.delete(key);
  }

  light(look: LightsLook | undefined): void {
    setGlow(this.#glows.lamp, look?.lamps.glow);
    setGlow(this.#glows.lens, look?.signals);
    for (const material of Object.values(this.#glows)) material.visible = look !== undefined;
  }

  update(worldTime: number, broken: ReadonlySet<number>, dt: number): void {
    this.#field.update(broken, dt);
    this.#switchLamps(broken);
    for (const heads of this.#heads.values()) {
      for (const head of heads) {
        const wanted = broken.has(head.prop.id) ? "dark" : this.#glowOf(head.prop, worldTime);
        if (wanted !== head.shown) this.#light(head, wanted);
      }
    }
  }

  #prime(bin: ResourceBin): InstancedMesh[] {
    const solid = [this.#lamp, this.#signal].flatMap((part) => this.#field.plant(GHOST.id, [part], [GHOST]));
    solid.push(...this.#plantLamps(GHOST.id, [GHOST]));
    const primers = [...solid, ...this.#plantLenses(GHOST.id, [GHOST])];
    this.drop(GHOST.id);
    for (const primer of primers) {
      primer.frustumCulled = false;
      bin.keepTree(primer);
    }
    return primers;
  }

  #plantLamps(key: number, lamps: readonly Prop[]): InstancedMesh[] {
    const [poles, glows] = this.#field.plant(key, [this.#lamp, this.#lampGlow], lamps);
    const spots = new Map(lamps.map((prop) => [prop.id, lampSpotOf(prop)]));
    [...spots.values()].forEach(({ tone }, i) => glows.setColorAt(i, this.#lampTones[tone]));
    this.#spots.set(key, spots);
    if (key !== GHOST.id) this.#lights.grid.add([...spots].filter(([id]) => !this.#dark.has(id)).map(([, spot]) => spot));
    return [poles, glows];
  }

  #switchLamps(broken: ReadonlySet<number>): void {
    if (broken.size === this.#dark.size && [...broken].every((id) => this.#dark.has(id))) return;
    for (const spots of this.#spots.values()) {
      for (const [id, spot] of spots) {
        if (broken.has(id) === this.#dark.has(id)) continue;
        if (broken.has(id)) this.#lights.grid.remove([spot]);
        else this.#lights.grid.add([spot]);
      }
    }
    this.#dark = new Set(broken);
  }

  #plantLenses(key: number, signals: readonly Prop[]): InstancedMesh[] {
    const [lenses, glows] = this.#field.plant(key, [this.#lens, this.#lensGlow], signals);
    const heads = signals.map((prop, i): SignalHead => ({ prop, lenses, first: i * this.#lensColours.length, shown: "dark" }));
    for (const head of heads) this.#light(head, "dark");
    glows.instanceColor = lenses.instanceColor;
    this.#heads.set(key, heads);
    return [lenses, glows];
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
