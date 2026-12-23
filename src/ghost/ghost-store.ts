import settings from "../../config/ghost.json";
import { timeKey, type RaceStyle } from "../course/course-store";
import type { RaceRules } from "../course/types";
import { GhostRun, type Ghost } from "./ghost-run";

export type GhostConditions = RaceStyle & { courseId: string; rules: RaceRules };
type StoredGhost = Ghost & { courseId: string; conditions: string; savedAt: string };

const STORAGE_KEY = "streetview-racer.ghosts";
const FORMAT_VERSION = 1;

export class GhostStore {
  readonly #storage: Storage;
  readonly #now: () => Date;

  constructor(storage: Storage, now: () => Date = () => new Date()) {
    this.#storage = storage;
    this.#now = now;
  }

  find(conditions: GhostConditions): GhostRun | undefined {
    const stored = this.#read().find((ghost) => isFor(ghost, conditions));
    if (!stored) return undefined;
    try {
      return new GhostRun(stored);
    } catch {
      return undefined;
    }
  }

  keepIfFastest(conditions: GhostConditions, ghost: Ghost): boolean {
    const known = this.find(conditions);
    if (known && known.seconds <= ghost.seconds) return false;
    const { courseId } = conditions;
    const saved = { ...ghost, courseId, conditions: keyOf(conditions), savedAt: this.#now().toISOString() };
    return this.#write([saved, ...this.#read().filter((other) => !isFor(other, conditions))]);
  }

  forget(courseId: string): void {
    const ghosts = this.#read();
    const kept = ghosts.filter((ghost) => ghost.courseId !== courseId);
    if (kept.length < ghosts.length) this.#write(kept);
  }

  makeRoom(): boolean {
    const ghosts = this.#read();
    if (ghosts.length === 0) return false;
    this.#write(withoutOldest(ghosts));
    return true;
  }

  #read(): StoredGhost[] {
    try {
      const { version, ghosts } = JSON.parse(this.#storage.getItem(STORAGE_KEY) ?? "{}") as { version?: unknown; ghosts?: unknown };
      return version === FORMAT_VERSION && Array.isArray(ghosts) ? ghosts.filter(isGhost) : [];
    } catch {
      return [];
    }
  }

  #write(ghosts: StoredGhost[]): boolean {
    let kept = ghosts;
    while (kept.length > 0) {
      const text = JSON.stringify({ version: FORMAT_VERSION, ghosts: kept });
      if (text.length <= settings.totalCharacters && this.#store(text)) return true;
      kept = withoutOldest(kept);
    }
    this.#storage.removeItem(STORAGE_KEY);
    return false;
  }

  #store(text: string): boolean {
    try {
      this.#storage.setItem(STORAGE_KEY, text);
      return true;
    } catch {
      return false;
    }
  }
}

function withoutOldest(ghosts: readonly StoredGhost[]): StoredGhost[] {
  const oldest = ghosts.reduce((a, b) => (b.savedAt < a.savedAt ? b : a));
  return ghosts.filter((ghost) => ghost !== oldest);
}

function keyOf({ rules, ...style }: GhostConditions): string {
  return `${rules}/${timeKey(style)}`;
}

function isFor(ghost: StoredGhost, conditions: GhostConditions): boolean {
  return ghost.courseId === conditions.courseId && ghost.conditions === keyOf(conditions);
}

function isGhost(value: unknown): value is StoredGhost {
  if (typeof value !== "object" || value === null) return false;
  const { courseId, conditions, savedAt, seconds, carId, gateTimes, track } = value as Partial<Record<keyof StoredGhost, unknown>>;
  const hasTexts = [courseId, conditions, savedAt, carId, track].every((text) => typeof text === "string");
  return hasTexts && Number.isFinite(seconds) && Array.isArray(gateTimes) && gateTimes.every(Number.isFinite);
}
