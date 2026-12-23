import settings from "../../config/areas.json";
import text from "../../config/text/map.json";
import type { Area } from "../geo/projection";
import { fill } from "../ui/dom";
import type { CourseStore, SavedCourse } from "./course-store";
import type { RushScores } from "./rush-scores";
import { closestArea } from "./same-area";

export type UsedArea = { area: Area; name?: string; usedAt: string };
export type AreaGroup = UsedArea & { courses: SavedCourse[] };
type Sources = { courses: Pick<CourseStore, "list">; rushScores: Pick<RushScores, "areas"> };

const { storageKey, mostRemembered, longestName } = settings;
const FORMAT_VERSION = 1;
const LONG_AGO = "";

export class AreaBook {
  readonly #storage: Storage;
  readonly #sources: Sources;
  readonly #now: () => Date;

  constructor(storage: Storage, sources: Sources, now: () => Date = () => new Date()) {
    this.#storage = storage;
    this.#sources = sources;
    this.#now = now;
  }

  get names(): string[] {
    return this.#readable.flatMap(({ name }) => name ?? []);
  }

  get #readable(): UsedArea[] {
    return attempt(() => this.#read()) ?? [];
  }

  groups(): AreaGroup[] {
    return groupByArea(this.#readable, this.#sources.courses.list());
  }

  find(area: Area): AreaGroup | undefined {
    const courses = attempt(() => this.#sources.courses.list()) ?? [];
    return closestArea(groupByArea(this.#readable, courses), area);
  }

  remember(area: Area): void {
    this.#change(area, { usedAt: this.#now().toISOString() });
  }

  name(area: Area, name: string): void {
    this.#change(area, { name: name.trim().slice(0, longestName) });
  }

  forget(area: Area): void {
    const known = this.#read();
    const forgotten = closestArea(known, area);
    this.#write(known.filter((used) => used !== forgotten));
  }

  #change(area: Area, changes: Partial<UsedArea>): void {
    const known = this.#read();
    const current = closestArea(known, area);
    const { usedAt = LONG_AGO, area: square = area, name } = current ?? this.find(area) ?? {};
    const changed = { area: square, ...(name ? { name } : {}), usedAt, ...changes };
    this.#write([changed, ...known.filter((used) => used !== current)]);
  }

  #read(): UsedArea[] {
    const stored = this.#storage.getItem(storageKey);
    if (stored === null) return (attempt(() => this.#sources.rushScores.areas) ?? []).map((area) => ({ area, usedAt: LONG_AGO }));
    try {
      return readAreas(JSON.parse(stored));
    } catch (error) {
      throw new Error(fill(text.areas.damaged, { detail: String(error) }));
    }
  }

  #write(areas: UsedArea[]): void {
    const kept = areas.length > mostRemembered ? this.#withoutOldest(areas) : areas;
    try {
      this.#storage.setItem(storageKey, JSON.stringify({ version: FORMAT_VERSION, areas: kept }));
    } catch (error) {
      throw new Error(fill(text.areas.blocked, { detail: String(error) }));
    }
  }

  #withoutOldest(areas: UsedArea[]): UsedArea[] {
    const courses = attempt(() => this.#sources.courses.list());
    if (!courses) return areas;
    const isSpare = ({ area }: UsedArea) => closestArea(courses, area) === undefined;
    const [oldest] = areas.slice(1).filter(isSpare).sort((a, b) => a.usedAt.localeCompare(b.usedAt));
    return areas.filter((used) => used !== oldest);
  }
}

export function groupByArea(used: readonly UsedArea[], courses: readonly SavedCourse[]): AreaGroup[] {
  const groups: AreaGroup[] = used.map((known) => ({ ...known, courses: [] }));
  const oldestFirst = [...courses].sort((a, b) => a.savedAt.localeCompare(b.savedAt));
  const homes = new Map<SavedCourse, AreaGroup>();
  for (const course of oldestFirst) {
    const known = closestArea(groups, course.area);
    const group = known ?? { area: course.area, usedAt: course.savedAt, courses: [] };
    if (!known) groups.push(group);
    if (course.savedAt > group.usedAt) group.usedAt = course.savedAt;
    homes.set(course, group);
  }
  for (const course of courses) homes.get(course)?.courses.push(course);
  return groups.sort((a, b) => b.usedAt.localeCompare(a.usedAt));
}

function readAreas(value: unknown): UsedArea[] {
  const { version, areas } = value as { version?: unknown; areas?: unknown };
  if (version !== FORMAT_VERSION || !Array.isArray(areas)) throw new Error("unknown format");
  for (const { area, name, usedAt } of areas as Partial<UsedArea>[]) {
    const isNamed = name === undefined || typeof name === "string";
    if (![area?.lat, area?.lon, area?.size].every(Number.isFinite) || !isNamed || typeof usedAt !== "string") throw new Error("an area is incomplete");
  }
  return areas as UsedArea[];
}

function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}
