import type { Area } from "../geo/projection";
import { fill } from "../ui/dom";
import { timeKey, type RaceStyle, type TimeKey } from "./course-store";
import { isSameArea } from "./same-area";

type Numbers = Record<string, number>;
type Bests<Score> = { area: Area; bests: Partial<Record<TimeKey, Score>> };
export type ScoreRecord<Score> = { best: Score; isNew: boolean };
export type ScoreShelf<Score> = {
  storageKey: string;
  most: number;
  rankedBy: keyof Score & string;
  fields: readonly (keyof Score & string)[];
  problems: { damaged: string; blocked: string };
};

const FORMAT_VERSION = 1;

export class AreaScores<Score extends Numbers> {
  readonly #storage: Storage;
  readonly #shelf: ScoreShelf<Score>;

  constructor(storage: Storage, shelf: ScoreShelf<Score>) {
    this.#storage = storage;
    this.#shelf = shelf;
  }

  get areas(): Area[] {
    return this.#read().map(({ area }) => area);
  }

  best(area: Area, style: RaceStyle): Score | undefined {
    return this.#read().find((scores) => isSameArea(scores.area, area))?.bests[timeKey(style)];
  }

  record(area: Area, style: RaceStyle, score: Score): ScoreRecord<Score> {
    const { rankedBy, fields, most } = this.#shelf;
    const kept = Object.fromEntries(fields.map((field) => [field, score[field]])) as Numbers as Score;
    const all = this.#read();
    const known = all.find((scores) => isSameArea(scores.area, area)) ?? { area, bests: {} as Bests<Score>["bests"] };
    const previous = known.bests[timeKey(style)];
    if (kept[rankedBy] === 0 || (previous && previous[rankedBy] >= kept[rankedBy])) return { best: previous ?? kept, isNew: false };
    const updated = { ...known, bests: { ...known.bests, [timeKey(style)]: kept } };
    this.#write([updated, ...all.filter((scores) => scores !== known)].slice(0, most));
    return { best: kept, isNew: true };
  }

  #read(): Bests<Score>[] {
    const { storageKey, fields, problems } = this.#shelf;
    const stored = this.#storage.getItem(storageKey);
    if (stored === null) return [];
    try {
      return readScores(JSON.parse(stored), fields);
    } catch (error) {
      throw new Error(fill(problems.damaged, { detail: String(error) }));
    }
  }

  #write(areas: Bests<Score>[]): void {
    const { storageKey, problems } = this.#shelf;
    try {
      this.#storage.setItem(storageKey, JSON.stringify({ version: FORMAT_VERSION, areas }));
    } catch (error) {
      throw new Error(fill(problems.blocked, { detail: String(error) }));
    }
  }
}

function readScores<Score extends Numbers>(value: unknown, fields: readonly (keyof Score & string)[]): Bests<Score>[] {
  const { version, areas } = value as { version?: unknown; areas?: unknown };
  if (version !== FORMAT_VERSION || !Array.isArray(areas)) throw new Error("unknown format");
  for (const { area, bests } of areas as Partial<Bests<Score>>[]) {
    const numbers = [area?.lat, area?.lon, area?.size, ...Object.values(bests ?? { missing: undefined }).flatMap((best) => fields.map((field) => best?.[field]))];
    if (!numbers.every(Number.isFinite)) throw new Error("a score is incomplete");
  }
  return areas as Bests<Score>[];
}
