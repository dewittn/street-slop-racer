import text from "../../config/text/map.json";
import type { Area, Point } from "../geo/projection";
import { fill } from "../ui/dom";
import type { RaceSetup, TrafficLevel } from "./types";

export type BestTimes = Partial<Record<TrafficLevel, number>>;
export type CourseResult = { seconds: number; traffic: TrafficLevel; isOpen: boolean };

export type CourseDetails = {
  name: string;
  area: Area;
  isCircuit: boolean;
  isOpen: boolean;
  laps: number;
  start: Point;
  finish?: Point;
  stops: Point[];
  closures: Point[];
  raceLength: number;
  setup: RaceSetup;
};

export type SavedCourse = CourseDetails & { id: string; savedAt: string; bestTimes: BestTimes; openTimes: BestTimes };

const STORAGE_KEY = "streetview-racer.courses";
const FORMAT_VERSION = 1;
const TRAFFIC_LEVELS: readonly TrafficLevel[] = ["none", "light", "heavy"];

type Fields = Record<string, unknown>;

export class CourseStoreError extends Error {
  override name = "CourseStoreError";
}

export class CourseStore {
  readonly #storage: Storage;
  readonly #now: () => Date;

  constructor(storage: Storage, now: () => Date = () => new Date()) {
    this.#storage = storage;
    this.#now = now;
  }

  list(): SavedCourse[] {
    const stored = this.#storage.getItem(STORAGE_KEY);
    if (stored === null) return [];
    try {
      return readCourses(JSON.parse(stored));
    } catch (error) {
      throw new CourseStoreError(fill(text.store.damaged, { detail: describe(error) }));
    }
  }

  save(course: CourseDetails & { id?: string }): SavedCourse {
    const courses = this.list();
    const known = course.id === undefined ? undefined : findCourse(courses, course.id);
    const saved = checkCourse({
      ...course,
      id: known?.id ?? crypto.randomUUID(),
      savedAt: this.#now().toISOString(),
      bestTimes: known?.bestTimes ?? {},
      openTimes: known?.openTimes ?? {},
    });
    this.#write([saved, ...courses.filter(({ id }) => id !== saved.id)]);
    return saved;
  }

  rename(id: string, name: string): SavedCourse {
    const courses = this.list();
    const renamed = checkCourse({ ...findCourse(courses, id), name });
    this.#write(courses.map((course) => (course.id === id ? renamed : course)));
    return renamed;
  }

  remove(id: string): void {
    this.#write(this.list().filter((course) => course.id !== id));
  }

  recordResult(id: string, { seconds, traffic, isOpen }: CourseResult): void {
    const courses = this.list();
    const course = findCourse(courses, id);
    const times = timesFor(course, isOpen);
    const improved = { ...times, [traffic]: Math.min(seconds, times[traffic] ?? Infinity) };
    const updated = checkCourse({ ...course, ...(isOpen ? { openTimes: improved } : { bestTimes: improved }) });
    this.#write(courses.map((other) => (other.id === id ? updated : other)));
  }

  bestTime(id: string, traffic: TrafficLevel, isOpen: boolean): number | undefined {
    const course = this.list().find((candidate) => candidate.id === id);
    return course && timesFor(course, isOpen)[traffic];
  }

  #write(courses: SavedCourse[]): void {
    try {
      this.#storage.setItem(STORAGE_KEY, JSON.stringify({ version: FORMAT_VERSION, courses }));
    } catch (error) {
      throw new CourseStoreError(fill(text.store.blocked, { detail: describe(error) }));
    }
  }
}

export function timesFor({ bestTimes, openTimes }: SavedCourse, isOpen: boolean): BestTimes {
  return isOpen ? openTimes : bestTimes;
}

function findCourse(courses: SavedCourse[], id: string): SavedCourse {
  const course = courses.find((candidate) => candidate.id === id);
  if (!course) throw new CourseStoreError(text.store.unknown);
  return course;
}

function checkCourse(course: SavedCourse): SavedCourse {
  try {
    return readCourse(course, "course");
  } catch (error) {
    throw new CourseStoreError(fill(text.store.invalid, { detail: describe(error) }));
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readCourses(value: unknown): SavedCourse[] {
  const { version, courses } = readFields(value, "file");
  if (version !== FORMAT_VERSION) throw new Error(`version is ${String(version)}, expected ${FORMAT_VERSION}`);
  return readList(courses, "courses", readCourse);
}

function readCourse(value: unknown, path: string): SavedCourse {
  const fields = readFields(value, path);
  const isCircuit = readFlag(fields.isCircuit, `${path}.isCircuit`);
  const isOpen = fields.isOpen !== undefined && readFlag(fields.isOpen, `${path}.isOpen`);
  if (isCircuit && isOpen) throw new Error(`${path} is both open and a circuit`);
  return {
    id: readText(fields.id, `${path}.id`),
    name: readText(fields.name, `${path}.name`),
    savedAt: readText(fields.savedAt, `${path}.savedAt`),
    area: readArea(fields.area, `${path}.area`),
    isCircuit,
    isOpen,
    laps: readPositive(fields.laps, `${path}.laps`),
    start: readPoint(fields.start, `${path}.start`),
    ...(fields.finish === undefined ? {} : { finish: readPoint(fields.finish, `${path}.finish`) }),
    stops: readList(fields.stops, `${path}.stops`, readPoint),
    closures: readList(fields.closures, `${path}.closures`, readPoint),
    raceLength: readPositive(fields.raceLength, `${path}.raceLength`),
    setup: readSetup(fields.setup, `${path}.setup`),
    bestTimes: readBestTimes(fields.bestTimes, `${path}.bestTimes`),
    openTimes: fields.openTimes === undefined ? {} : readBestTimes(fields.openTimes, `${path}.openTimes`),
  };
}

function readArea(value: unknown, path: string): Area {
  const { lat, lon, size } = readFields(value, path);
  return {
    lat: readNumber(lat, `${path}.lat`),
    lon: readNumber(lon, `${path}.lon`),
    size: readPositive(size, `${path}.size`),
  };
}

function readPoint(value: unknown, path: string): Point {
  const { x, z } = readFields(value, path);
  return { x: readNumber(x, `${path}.x`), z: readNumber(z, `${path}.z`) };
}

function readSetup(value: unknown, path: string): RaceSetup {
  const { traffic, rivals, carId } = readFields(value, path);
  const level = TRAFFIC_LEVELS.find((known) => known === traffic);
  if (!level) throw new Error(`${path}.traffic is not a traffic level`);
  const count = readNumber(rivals, `${path}.rivals`);
  if (count < 0) throw new Error(`${path}.rivals is negative`);
  return { traffic: level, rivals: count, carId: readText(carId, `${path}.carId`) };
}

function readBestTimes(value: unknown, path: string): BestTimes {
  const fields = readFields(value, path);
  const times: BestTimes = {};
  for (const level of TRAFFIC_LEVELS) {
    if (fields[level] !== undefined) times[level] = readPositive(fields[level], `${path}.${level}`);
  }
  return times;
}

function readFields(value: unknown, path: string): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${path} is not an object`);
  return value as Fields;
}

function readList<T>(value: unknown, path: string, read: (item: unknown, path: string) => T): T[] {
  if (!Array.isArray(value)) throw new Error(`${path} is not a list`);
  return value.map((item, i) => read(item, `${path}[${i}]`));
}

function readText(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${path} is missing`);
  return value;
}

function readFlag(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${path} is not true or false`);
  return value;
}

function readNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${path} is not a number`);
  return value;
}

function readPositive(value: unknown, path: string): number {
  const number = readNumber(value, path);
  if (number <= 0) throw new Error(`${path} is not above zero`);
  return number;
}
