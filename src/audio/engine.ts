import audio from "../../config/audio.json";
import type { VehicleState } from "../sim/types";
import { engineHz, selectGear } from "./gearbox";
import { filterNode, gainNode, glide } from "./nodes";

const { engine } = audio;
const LAYERS: { type: OscillatorType; ratio: number; level: number }[] = [
  { type: "sawtooth", ratio: 1, level: 0.45 },
  { type: "square", ratio: 0.5, level: 0.3 },
  { type: "triangle", ratio: 2.01, level: 0.35 },
  { type: "sine", ratio: 0.25, level: 0.5 },
];
const PULSE_DEPTH = 0.18;

export class EngineSound {
  readonly #output: GainNode;
  readonly #filter: BiquadFilterNode;
  readonly #layers: { oscillator: OscillatorNode; ratio: number }[];
  readonly #pulse: OscillatorNode;
  #gear = 0;
  #load = 0;
  #speed = 0;
  #cut = 0;

  constructor(context: AudioContext, bus: AudioNode) {
    this.#output = gainNode(context, 0, bus);
    this.#filter = filterNode(context, "lowpass", { hz: engine.cutoffIdleHz, q: 1.4 }, this.#output);
    const tremolo = gainNode(context, 1 - PULSE_DEPTH, this.#filter);
    this.#layers = LAYERS.map(({ type, ratio, level }) => {
      const oscillator = context.createOscillator();
      oscillator.type = type;
      oscillator.frequency.value = engine.idleHz * ratio;
      oscillator.connect(gainNode(context, level, tremolo));
      oscillator.start();
      return { oscillator, ratio };
    });
    this.#pulse = context.createOscillator();
    this.#pulse.frequency.value = engine.idleHz / 2;
    const depth = context.createGain();
    depth.gain.value = PULSE_DEPTH;
    this.#pulse.connect(depth).connect(tremolo.gain);
    this.#pulse.start();
  }

  update({ forwardSpeed, isBraking, isBoosting }: VehicleState, dt: number): void {
    const speed = Math.abs(forwardSpeed);
    const acceleration = dt > 0 ? (speed - this.#speed) / dt : 0;
    this.#speed = speed;
    let target = Math.min(1, Math.max(0, acceleration / engine.fullLoadAcceleration));
    if (isBoosting) target = 1;
    if (isBraking) target = 0;
    this.#load += (target - this.#load) * Math.min(1, dt * 7);
    const gear = selectGear(speed, this.#gear);
    if (gear > this.#gear) this.#cut = engine.shiftCutSeconds;
    this.#gear = gear;
    this.#cut = Math.max(0, this.#cut - dt);
    this.#apply(engineHz(speed, gear, this.#load), speed);
  }

  dispose(): void {
    for (const oscillator of [this.#pulse, ...this.#layers.map((layer) => layer.oscillator)]) oscillator.stop();
  }

  #apply(hz: number, speed: number): void {
    for (const { oscillator, ratio } of this.#layers) glide(oscillator.frequency, hz * ratio, 0.04);
    glide(this.#pulse.frequency, hz / 2);
    const revs = (hz - engine.idleHz) / (engine.redlineHz - engine.idleHz);
    glide(this.#filter.frequency, engine.cutoffIdleHz + revs * engine.cutoffRevHz + this.#load * engine.cutoffLoadHz);
    const idleDip = speed < 1 ? 0.6 : 1;
    const shiftDip = this.#cut > 0 ? 0.55 : 1;
    glide(this.#output.gain, engine.volume * (0.65 + this.#load * 0.35) * idleDip * shiftDip, 0.03);
  }
}
