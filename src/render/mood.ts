import usual from "../../config/race-look.json";
import times from "../../config/times-of-day.json";
import type { TimeOfDay } from "../course/time-of-day";

export type RaceLook = typeof usual;
export type PaintedSky = typeof times.night.paintedSky;
export type LightsLook = typeof times.night.lights;
export type Mood = { look: RaceLook; paintedSky?: PaintedSky; lights?: LightsLook };

type Changes = Record<string, unknown>;

export function moodFor(time: TimeOfDay): Mood {
  const { look: changes, ...extras }: { look: Changes; paintedSky?: PaintedSky; lights?: LightsLook } = times[time];
  return { ...extras, look: withChanges(usual, changes) };
}

export function withChanges<T extends object>(base: T, changes: Changes): T {
  const changed = { ...base } as Changes;
  for (const [key, change] of Object.entries(changes)) {
    if (!(key in base)) throw new Error(`"${key}" in config/times-of-day.json is not a setting in config/race-look.json.`);
    changed[key] = isGroup(change) ? withChanges(changed[key] as object, change) : change;
  }
  return changed as T;
}

function isGroup(value: unknown): value is Changes {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
