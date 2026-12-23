import audio from "../../config/audio.json";
import type { RaceEvent, VehicleState } from "../sim/types";
import { filterNode } from "./nodes";

type Tone = { hz: number; seconds: number; delay?: number; level?: number; type?: OscillatorType; slideTo?: number };
type Burst = { hz: number; seconds: number; level: number; type?: BiquadFilterType; slideTo?: number; q?: number };

const { effects, honkBack } = audio;
const GOLDEN_SHARE = 0.618034;
const ATTACK_S = 0.008;
const SILENT = 0.0001;

export class Effects {
  readonly #context: AudioContext;
  readonly #noise: AudioBuffer;
  readonly #bus: AudioNode;
  readonly #lastPlayed = new Map<string, number>();

  constructor(context: AudioContext, noise: AudioBuffer, bus: AudioNode) {
    this.#context = context;
    this.#noise = noise;
    this.#bus = bus;
  }

  play(event: RaceEvent, listener: VehicleState): void {
    switch (event.type) {
      case "count":
        return this.#tone({ hz: 440, seconds: 0.18, type: "square", level: 0.25 });
      case "go":
        return this.#tone({ hz: 880, seconds: 0.55, type: "square", level: 0.3 });
      case "gate":
        return this.#chime([784, 1175], 0.07);
      case "corner":
        return this.#chime([784, 988, 1175, 1568], 0.055);
      case "clock-low":
        return this.#tone({ hz: event.secondsLeft <= 3 ? 1175 : 784, seconds: 0.09, type: "square", level: 0.2 });
      case "time-up":
        return this.#chime(event.isCleared ? [523, 659, 784, 1047, 1319] : [523, 415, 330, 262], 0.15);
      case "lap":
        return this.#chime([659, 880, 1319], 0.09);
      case "course-alert":
        return this.#chime([523, 392], 0.16);
      case "near-miss":
        return this.#burst({ hz: 500, slideTo: 2600, seconds: 0.32, level: 0.5, type: "bandpass", q: 2.5 });
      case "horn":
        return this.#horn();
      case "honk-back":
        return this.#honkBack(event.carId, Math.hypot(event.at.x - listener.x, event.at.z - listener.z));
      case "style-move":
        return this.#tone({ hz: 560 * 2 ** (event.multiplier / 8), seconds: 0.12, level: 0.16, type: "triangle" });
      case "chain-end":
        if (event.moves < 2) return;
        return event.isBanked ? this.#chime([784, 988, 1175, 1568], 0.055) : this.#chime([392, 330, 262], 0.1);
      case "takedown":
        if (event.isByPlayer) this.#takedown();
        return;
      case "finish":
        if (event.isPlayer) this.#chime([523, 659, 784, 1047, 784, 1047], 0.12);
        return;
      default:
        return this.#playImpact(event);
    }
  }

  #playImpact(event: RaceEvent): void {
    if (event.type === "crash" && event.isPlayer) {
      const force = Math.min(1, Math.max(0.25, event.severity));
      this.#burst({ hz: 2600, slideTo: 200, seconds: 0.25 + force * 0.35, level: force });
      this.#tone({ hz: 110, slideTo: 40, seconds: 0.3, level: force * 0.8 });
      if (event.isWreck) this.#shatter();
    } else if (event.type === "traffic-hit" && this.#isDue("traffic-hit", effects.trafficHitGapSeconds)) {
      this.#burst({ hz: 1800, slideTo: 160, seconds: 0.3, level: event.severity * (event.isPlayer ? 0.6 : 0.3) });
    } else if (event.type === "scrape" && event.isPlayer && this.#isDue("scrape", effects.scrapeGapSeconds)) {
      this.#burst({ hz: 3200, seconds: 0.2, level: 0.22, type: "bandpass", q: 4 });
    } else if (event.type === "landing" && event.isPlayer) {
      this.#tone({ hz: 90, slideTo: 35, seconds: 0.25, level: Math.min(0.8, 0.3 + event.airTime * 0.4) });
      this.#burst({ hz: 700, seconds: 0.18, level: 0.35 });
    } else if (event.type === "slingshot" && event.isPlayer) {
      this.#burst({ hz: 900, slideTo: 3400, seconds: 0.55, level: 0.5, type: "bandpass", q: 1.4 });
    } else if (event.type === "prop" && this.#isDue("prop", effects.propGapSeconds)) {
      this.#burst({ hz: 1400, slideTo: 300, seconds: 0.16, level: 0.45 });
    }
  }

  #horn(): void {
    for (const delay of [0, 0.2]) for (const hz of [370, 466]) this.#tone({ hz, seconds: 0.15, delay, level: 0.22, type: "sawtooth" });
  }

  #honkBack(carId: number, metres: number): void {
    const own = (carId * GOLDEN_SHARE) % 1;
    const hz = honkBack.lowestHz + honkBack.spreadHz * own;
    const level = honkBack.level / (1 + metres / honkBack.halfVolumeM);
    for (const note of [hz, hz * honkBack.interval]) this.#tone({ hz: note, seconds: 0.2 + own * 0.35, delay: 0.25 + own * 0.5, level, type: "sawtooth" });
  }

  #takedown(): void {
    this.#burst({ hz: 3000, slideTo: 120, seconds: 0.7, level: 0.9 });
    this.#tone({ hz: 150, slideTo: 32, seconds: 0.6, level: 0.9 });
    [392, 523, 784].forEach((hz, i) => this.#tone({ hz, seconds: 0.45, delay: 0.1 + i * 0.09, level: 0.24, type: "square" }));
  }

  #shatter(): void {
    this.#burst({ hz: 4200, slideTo: 7200, seconds: 0.55, level: 0.4, type: "highpass" });
    this.#chime([2093, 2637, 3136], 0.06);
  }

  #isDue(key: string, gap: number): boolean {
    const now = this.#context.currentTime;
    if (now - (this.#lastPlayed.get(key) ?? -gap) < gap) return false;
    this.#lastPlayed.set(key, now);
    return true;
  }

  #chime(notes: number[], spacing: number): void {
    notes.forEach((hz, i) => this.#tone({ hz, seconds: 0.3, delay: i * spacing, level: 0.28, type: "triangle" }));
  }

  #tone({ hz, seconds, delay = 0, level = 0.3, type = "sine", slideTo }: Tone): void {
    const start = this.#context.currentTime + delay;
    const oscillator = this.#context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(hz, start);
    if (slideTo) oscillator.frequency.exponentialRampToValueAtTime(slideTo, start + seconds);
    oscillator.connect(this.#envelope(start, seconds, level));
    oscillator.start(start);
    oscillator.stop(start + seconds);
  }

  #burst({ hz, seconds, level, type = "lowpass", slideTo, q }: Burst): void {
    const start = this.#context.currentTime;
    const source = this.#context.createBufferSource();
    source.buffer = this.#noise;
    const filter = filterNode(this.#context, type, { hz, q }, this.#envelope(start, seconds, level));
    if (slideTo) filter.frequency.exponentialRampToValueAtTime(slideTo, start + seconds);
    source.connect(filter);
    source.start(start, Math.random());
    source.stop(start + seconds);
  }

  #envelope(start: number, seconds: number, level: number): GainNode {
    const gain = this.#context.createGain();
    gain.gain.setValueAtTime(SILENT, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(SILENT, level * effects.volume), start + ATTACK_S);
    gain.gain.exponentialRampToValueAtTime(SILENT, start + seconds);
    gain.connect(this.#bus);
    return gain;
  }
}
