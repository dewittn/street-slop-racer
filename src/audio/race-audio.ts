import audio from "../../config/audio.json";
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
  #desk: SoundDesk;
  #distance = 0;
  #isPaused = false;
  #isMuted = readMuted();

  constructor(card: SoundCard, signal: Signal) {
    this.#card = card;
    this.#signal = signal;
    this.#desk = new SoundDesk(card.context, this.#levels, signal);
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

  listenFrom(metres: number): void {
    this.#distance = metres;
    this.#desk.balance(this.#levels, MOVE_S);
  }

  toggleMute(): boolean {
    this.#isMuted = !this.#isMuted;
    this.#desk.balance(this.#levels, MUTE_S);
    try {
      localStorage.setItem(audio.muteStorageKey, String(this.#isMuted));
    } catch {
      return this.#isMuted;
    }
    return this.#isMuted;
  }

  dispose(): void {
    this.#desk.dispose();
  }

  get #levels(): Levels {
    return {
      master: this.#isMuted ? 0 : audio.masterVolume,
      running: this.#isPaused ? 0 : 1 / (1 + this.#distance / audio.halfVolumeM),
    };
  }

  #moveTo(context: AudioContext): void {
    this.#desk.dispose();
    this.#desk = new SoundDesk(context, this.#levels, this.#signal);
  }
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(audio.muteStorageKey) === "true";
  } catch {
    return false;
  }
}
