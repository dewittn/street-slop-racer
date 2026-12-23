import audio from "../../config/audio.json";
import type { Signal } from "../sim/horn";
import { filterNode, gainNode, glide } from "./nodes";

type Note = { hz: number; from: number; until: number };
type Chord = { volume: number; wave: string; notes: number[]; cutoffHz: number; attack: number; release: number; sweep?: { hz: number; perSecond: number } };
export type HornVoice = { update(isSounding: boolean): void; dispose(): void };

const { horns, tune } = audio;

export function hornVoice(signal: Signal, context: AudioContext, bus: AudioNode): HornVoice {
  return signal === "musical" ? new TuneVoice(context, bus) : new ChordVoice(horns[signal], context, bus);
}

export function tuneNotes(from: number): Note[] {
  let at = from;
  return tune.notes.map(([hz, beats]) => {
    const start = at;
    at += beats * tune.beatSeconds;
    return { hz, from: start, until: at - tune.gapSeconds };
  });
}

class ChordVoice implements HornVoice {
  readonly #chord: Chord;
  readonly #gain: GainNode;
  readonly #oscillators: OscillatorNode[];

  constructor(chord: Chord, context: AudioContext, bus: AudioNode) {
    this.#chord = chord;
    this.#gain = gainNode(context, 0, bus);
    const filter = filterNode(context, "lowpass", { hz: chord.cutoffHz }, this.#gain);
    const notes = chord.notes.map((hz) => startNote(context, { hz, wave: chord.wave }, filter));
    this.#oscillators = chord.sweep ? [...notes, sweepAll(context, notes, chord.sweep)] : notes;
  }

  update(isSounding: boolean): void {
    const { volume, notes, attack, release } = this.#chord;
    glide(this.#gain.gain, isSounding ? volume / Math.sqrt(notes.length) : 0, isSounding ? attack : release);
  }

  dispose(): void {
    for (const oscillator of this.#oscillators) oscillator.stop();
  }
}

class TuneVoice implements HornVoice {
  readonly #context: AudioContext;
  readonly #gain: GainNode;
  readonly #oscillator: OscillatorNode;
  #busyUntil = 0;

  constructor(context: AudioContext, bus: AudioNode) {
    this.#context = context;
    this.#gain = gainNode(context, 0, bus);
    this.#oscillator = startNote(context, { hz: tune.notes[0][0], wave: tune.wave }, filterNode(context, "lowpass", { hz: tune.cutoffHz }, this.#gain));
  }

  update(isSounding: boolean): void {
    const now = this.#context.currentTime;
    if (!isSounding || now < this.#busyUntil) return;
    const notes = tuneNotes(now);
    for (const { hz, from, until } of notes) {
      this.#oscillator.frequency.setValueAtTime(hz, from);
      this.#gain.gain.setValueAtTime(tune.volume, from);
      this.#gain.gain.setValueAtTime(0, until);
    }
    this.#busyUntil = notes[notes.length - 1].until + tune.beatSeconds;
  }

  dispose(): void {
    this.#oscillator.stop();
  }
}

function startNote(context: AudioContext, { hz, wave }: { hz: number; wave: string }, output: AudioNode): OscillatorNode {
  const oscillator = context.createOscillator();
  oscillator.type = wave as OscillatorType;
  oscillator.frequency.value = hz;
  oscillator.connect(output);
  oscillator.start();
  return oscillator;
}

function sweepAll(context: AudioContext, notes: readonly OscillatorNode[], { hz, perSecond }: { hz: number; perSecond: number }): OscillatorNode {
  const reach = context.createGain();
  reach.gain.value = hz;
  for (const { frequency } of notes) reach.connect(frequency);
  return startNote(context, { hz: perSecond, wave: "triangle" }, reach);
}
