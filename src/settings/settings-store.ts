import controls from "../../config/controls.json";
import type { CrashRules } from "../sim/contacts";
import { isUnits, unitsFor, type Units } from "./units";

export type CarHits = "through" | "bounce" | "damage";
export type Settings = { steering: number; units: Units; wallCrashes: boolean; carHits: CarHits; ghost: boolean; sound: boolean };

export const CAR_HITS: readonly CarHits[] = ["through", "bounce", "damage"];
const STORAGE_KEY = "streetview-racer.settings";
const { min, max, step, default: usualSteering } = controls.sensitivity;

export class SettingsStore {
  readonly #storage: Storage;
  readonly #listeners = new Set<() => void>();
  #current: Settings;

  constructor(storage: Storage, language: string) {
    this.#storage = storage;
    this.#current = { steering: usualSteering, units: unitsFor(language), wallCrashes: true, carHits: "bounce", ghost: true, sound: true, ...readSaved(storage) };
  }

  get steering(): number {
    return this.#current.steering;
  }

  get units(): Units {
    return this.#current.units;
  }

  get wallCrashes(): boolean {
    return this.#current.wallCrashes;
  }

  get carHits(): CarHits {
    return this.#current.carHits;
  }

  get crashRules(): CrashRules {
    const { wallCrashes, carHits } = this.#current;
    return { canWreck: wallCrashes, bouncesOffCars: carHits !== "through", takesDamage: carHits === "damage" };
  }

  get ghost(): boolean {
    return this.#current.ghost;
  }

  get sound(): boolean {
    return this.#current.sound;
  }

  change(changes: Partial<Settings>): void {
    const steering = roundToStep(changes.steering ?? this.steering);
    this.#current = { ...this.#current, ...changes, steering };
    try {
      this.#storage.setItem(STORAGE_KEY, JSON.stringify(this.#current));
    } finally {
      for (const listener of this.#listeners) listener();
    }
  }

  toggleSound(): void {
    this.change({ sound: !this.sound });
  }

  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}

function readSaved(storage: Storage): Partial<Settings> {
  const saved = parse(storage.getItem(STORAGE_KEY));
  return {
    ...(typeof saved.steering === "number" && Number.isFinite(saved.steering) ? { steering: roundToStep(saved.steering) } : {}),
    ...(isUnits(saved.units) ? { units: saved.units } : {}),
    ...(typeof saved.wallCrashes === "boolean" ? { wallCrashes: saved.wallCrashes } : {}),
    ...readCarHits(saved),
    ...(typeof saved.ghost === "boolean" ? { ghost: saved.ghost } : {}),
    ...(typeof saved.sound === "boolean" ? { sound: saved.sound } : {}),
  };
}

function readCarHits({ carHits, carBounces }: Record<string, unknown>): Partial<Settings> {
  const known = CAR_HITS.find((choice) => choice === carHits);
  if (known) return { carHits: known };
  return typeof carBounces === "boolean" ? { carHits: carBounces ? "bounce" : "through" } : {};
}

function parse(stored: string | null): Record<string, unknown> {
  try {
    return (JSON.parse(stored ?? "{}") ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function roundToStep(value: number): number {
  const steps = Math.round((value - min) / step);
  return Number(Math.min(max, Math.max(min, min + steps * step)).toFixed(2));
}
