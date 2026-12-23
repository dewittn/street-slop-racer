import audio from "../../config/audio.json";
import type { VehicleState } from "../sim/types";
import { filterNode, gainNode, glide, noiseLoop } from "./nodes";

const { screech, wind, boost } = audio;

export function screechLevel({ slipAngle, forwardSpeed, isDrifting, isGrounded }: VehicleState): number {
  if (!isDrifting || !isGrounded) return 0;
  const slide = (Math.abs(slipAngle) - screech.startSlip) / (screech.fullSlip - screech.startSlip);
  const pace = Math.min(1, Math.abs(forwardSpeed) / screech.fullSpeed);
  return Math.min(1, Math.max(0.25, slide)) * pace;
}

export class RoadNoise {
  readonly #screech: GainNode;
  readonly #screechTone: BiquadFilterNode;
  readonly #wind: GainNode;
  readonly #windTone: BiquadFilterNode;
  readonly #boost: GainNode;
  readonly #boostTone: BiquadFilterNode;
  readonly #loops: AudioBufferSourceNode[];

  constructor(context: AudioContext, noise: AudioBuffer, bus: AudioNode) {
    this.#screech = gainNode(context, 0, bus);
    this.#screechTone = filterNode(context, "bandpass", { hz: screech.hz, q: 9 }, this.#screech);
    this.#wind = gainNode(context, 0, bus);
    this.#windTone = filterNode(context, "lowpass", { hz: wind.hz }, this.#wind);
    this.#boost = gainNode(context, 0, bus);
    this.#boostTone = filterNode(context, "bandpass", { hz: boost.hz, q: 1.6 }, this.#boost);
    this.#loops = [this.#screechTone, this.#windTone, this.#boostTone].map((tone) => noiseLoop(context, noise, tone));
  }

  update(vehicle: VehicleState): void {
    const slide = screechLevel(vehicle);
    glide(this.#screech.gain, slide * screech.volume * 3, 0.06);
    glide(this.#screechTone.frequency, screech.hz * (0.85 + slide * 0.3 + Math.random() * 0.05));
    const pace = Math.min(1, Math.abs(vehicle.forwardSpeed) / wind.fullSpeed);
    const draft = Math.min(1, vehicle.slipstream);
    glide(this.#wind.gain, pace * pace * wind.volume * (1 + draft * wind.draftVolume), 0.2);
    glide(this.#windTone.frequency, wind.hz * (0.5 + pace) * (1 + draft * wind.draftPitch), 0.2);
    glide(this.#boost.gain, vehicle.isBoosting ? boost.volume * 2 : 0, 0.08);
    glide(this.#boostTone.frequency, boost.hz * (vehicle.isBoosting ? 2.4 : 1), 0.5);
  }

  dispose(): void {
    for (const loop of this.#loops) loop.stop();
  }
}
