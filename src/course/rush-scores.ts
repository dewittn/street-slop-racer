import tuning from "../../config/rush.json";
import text from "../../config/text/rush.json";
import type { Area } from "../geo/projection";
import { fill } from "../ui/dom";
import { timeKey, type RaceStyle, type TimeKey } from "./course-store";
import { isSameArea } from "./same-area";

export type RushBest = { points: number; corners: number };
type AreaScores = { area: Area; bests: Partial<Record<TimeKey, RushBest>> };

const { storageKey, most } = tuning.scores;
const FORMAT_VERSION = 1;

export class RushScores {
  readonly #storage: Storage;

  constructor(storage: Storage) {
    this.#storage = storage;
  }

  get areas(): Area[] {
    return this.#read().map(({ area }) => area);
  }

  best(area: Area, style: RaceStyle): RushBest | undefined {
    return this.#read().find((scores) => isSameArea(scores.area, area))?.bests[timeKey(style)];
  }

  record(area: Area, style: RaceStyle, { points, corners }: RushBest): { best: RushBest; isNew: boolean } {
    const all = this.#read();
    const known = all.find((scores) => isSameArea(scores.area, area)) ?? { area, bests: {} };
    const previous = known.bests[timeKey(style)];
    if (points === 0 || (previous && previous.points >= points)) return { best: previous ?? { points, corners }, isNew: false };
    const best = { points, corners };
    const updated = { ...known, bests: { ...known.bests, [timeKey(style)]: best } };
    this.#write([updated, ...all.filter((scores) => scores !== known)].slice(0, most));
    return { best, isNew: true };
  }

  #read(): AreaScores[] {
    const stored = this.#storage.getItem(storageKey);
    if (stored === null) return [];
    try {
      return readScores(JSON.parse(stored));
    } catch (error) {
      throw new Error(fill(text.problems.damaged, { detail: String(error) }));
    }
  }

  #write(areas: AreaScores[]): void {
    try {
      this.#storage.setItem(storageKey, JSON.stringify({ version: FORMAT_VERSION, areas }));
    } catch (error) {
      throw new Error(fill(text.problems.blocked, { detail: String(error) }));
    }
  }
}

function readScores(value: unknown): AreaScores[] {
  const { version, areas } = value as { version?: unknown; areas?: unknown };
  if (version !== FORMAT_VERSION || !Array.isArray(areas)) throw new Error("unknown format");
  for (const { area, bests } of areas as Partial<AreaScores>[]) {
    const numbers = [area?.lat, area?.lon, area?.size, ...Object.values(bests ?? { missing: undefined }).flatMap((best) => [best?.points, best?.corners])];
    if (!numbers.every(Number.isFinite)) throw new Error("a score is incomplete");
  }
  return areas as AreaScores[];
}
