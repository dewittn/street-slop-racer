import type { RaceEvent, VehicleState } from "../sim/types";
import type { Signal } from "../sim/horn";
import { Effects } from "./effects";
import { EngineSound } from "./engine";
import { hornVoice, type HornVoice } from "./horn-voice";
import { gainNode, glide, noiseBuffer } from "./nodes";
import { RoadNoise } from "./road-noise";

export type Levels = { master: number; running: number };

export class SoundDesk {
  readonly context: AudioContext;
  readonly #output: DynamicsCompressorNode;
  readonly #master: GainNode;
  readonly #running: GainNode;
  readonly #engine: EngineSound;
  readonly #road: RoadNoise;
  readonly #horn: HornVoice;
  readonly #effects: Effects;

  constructor(context: AudioContext, { master, running }: Levels, signal: Signal) {
    this.context = context;
    this.#output = context.createDynamicsCompressor();
    this.#output.connect(context.destination);
    this.#master = gainNode(context, master, this.#output);
    this.#running = gainNode(context, running, this.#master);
    const noise = noiseBuffer(context);
    this.#engine = new EngineSound(context, this.#running);
    this.#road = new RoadNoise(context, noise, this.#running);
    this.#horn = hornVoice(signal, context, this.#running);
    this.#effects = new Effects(context, noise, this.#master);
  }

  play(vehicle: VehicleState, events: readonly RaceEvent[], dt: number): void {
    this.#engine.update(vehicle, dt);
    this.#road.update(vehicle);
    this.#horn.update(vehicle.isSounding);
    for (const event of events) this.#effects.play(event, vehicle);
  }

  balance({ master, running }: Levels, seconds: number): void {
    glide(this.#master.gain, master, seconds);
    glide(this.#running.gain, running, seconds);
  }

  dispose(): void {
    this.#engine.dispose();
    this.#road.dispose();
    this.#horn.dispose();
    this.#output.disconnect();
  }
}
