import audio from "../../config/audio.json";
import type { RaceEvent, RaceView } from "../sim/types";
import { Effects } from "./effects";
import { EngineSound } from "./engine";
import { gainNode, glide, noiseBuffer } from "./nodes";
import { RoadNoise } from "./road-noise";

export class RaceAudio {
  readonly #context = new AudioContext();
  readonly #master: GainNode;
  readonly #running: GainNode;
  readonly #engine: EngineSound;
  readonly #road: RoadNoise;
  readonly #effects: Effects;
  #distance = 0;
  #isPaused = false;
  #isMuted = readMuted();

  constructor() {
    const compressor = this.#context.createDynamicsCompressor();
    compressor.connect(this.#context.destination);
    this.#master = gainNode(this.#context, this.#isMuted ? 0 : audio.masterVolume, compressor);
    this.#running = gainNode(this.#context, 1, this.#master);
    const noise = noiseBuffer(this.#context);
    this.#engine = new EngineSound(this.#context, this.#running);
    this.#road = new RoadNoise(this.#context, noise, this.#running);
    this.#effects = new Effects(this.#context, noise, this.#master);
  }

  async resume(): Promise<void> {
    if (this.#context.state === "suspended") await this.#context.resume();
  }

  update(view: RaceView, events: readonly RaceEvent[], dt: number): void {
    if (this.#context.state !== "running") return;
    this.#engine.update(view.player.vehicle, dt);
    this.#road.update(view.player.vehicle);
    for (const event of events) this.#effects.play(event);
  }

  setPaused(isPaused: boolean): void {
    this.#isPaused = isPaused;
    this.#balance(0.03);
  }

  listenFrom(metres: number): void {
    this.#distance = metres;
    this.#balance(0.06);
  }

  toggleMute(): boolean {
    this.#isMuted = !this.#isMuted;
    glide(this.#master.gain, this.#isMuted ? 0 : audio.masterVolume, 0.02);
    try {
      localStorage.setItem(audio.muteStorageKey, String(this.#isMuted));
    } catch {
      return this.#isMuted;
    }
    return this.#isMuted;
  }

  #balance(seconds: number): void {
    glide(this.#running.gain, this.#isPaused ? 0 : 1 / (1 + this.#distance / audio.halfVolumeM), seconds);
  }

  dispose(): void {
    if (this.#context.state !== "closed") void this.#context.close();
  }
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(audio.muteStorageKey) === "true";
  } catch {
    return false;
  }
}
