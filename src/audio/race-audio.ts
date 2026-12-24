import audio from "../../config/audio.json";
import type { SettingsStore } from "../settings/settings-store";
import type { Signal } from "../sim/horn";
import type { RaceEvent, RaceView } from "../sim/types";
import type { SoundCard } from "./sound-card";
import { SoundDesk, type Levels } from "./sound-desk";

const PAUSE_S = 0.03;
const MOVE_S = 0.06;
const MUTE_S = 0.02;

export class RaceAudio {
  readonly #card: SoundCard;
  readonly #signal: Signal;
  readonly #settings: SettingsStore;
  readonly #stopListening: () => void;
  #desk: SoundDesk;
  #distance = 0;
  #isPaused = false;
  #pace = 1;

  constructor(card: SoundCard, signal: Signal, settings: SettingsStore) {
    this.#card = card;
    this.#signal = signal;
    this.#settings = settings;
    this.#desk = new SoundDesk(card.context, this.#levels, signal);
    this.#stopListening = settings.onChange(() => this.#desk.balance(this.#levels, MUTE_S));
  }

  resume(): void {
    this.#card.wake();
  }

  update(view: RaceView, events: readonly RaceEvent[], dt: number): void {
    this.#card.keepAlive(dt);
    const { context } = this.#card;
    if (context !== this.#desk.context) this.#moveTo(context);
    if (context.state === "running") this.#desk.play(view.player.vehicle, events, dt);
  }

  setPaused(isPaused: boolean): void {
    this.#isPaused = isPaused;
    this.#desk.balance(this.#levels, PAUSE_S);
  }

  followPace(pace: number): void {
    if (pace === this.#pace) return;
    this.#pace = pace;
    this.#desk.balance(this.#levels, MOVE_S);
  }

  listenFrom(metres: number): void {
    this.#distance = metres;
    this.#desk.balance(this.#levels, MOVE_S);
  }

  dispose(): void {
    this.#stopListening();
    this.#desk.dispose();
  }

  get #levels(): Levels {
    const { slowMotionVolume, halfVolumeM, masterVolume } = audio;
    const hush = slowMotionVolume + (1 - slowMotionVolume) * this.#pace;
    return {
      master: this.#settings.sound ? masterVolume : 0,
      running: this.#isPaused ? 0 : hush / (1 + this.#distance / halfVolumeM),
    };
  }

  #moveTo(context: AudioContext): void {
    this.#desk.dispose();
    this.#desk = new SoundDesk(context, this.#levels, this.#signal);
  }
}
