import text from "../../config/text/map.json";
import type { Area, Point } from "../geo/projection";
import { fill } from "../ui/dom";
import { readHorn, USUAL_HORN } from "./horns";
import { readTimeOfDay, USUAL_TIME } from "./time-of-day";
import type { RaceRules, RaceSetup, SpeedClass, TrafficLevel } from "./types";

export type RaceStyle = Pick<RaceSetup, "traffic" | "speed">;
export type TimeKey = TrafficLevel | `${Exclude<SpeedClass, "street">}-${TrafficLevel}`;
export type BestTimes = Partial<Record<TimeKey, number>>;
export type CourseResult = RaceStyle & { seconds: number; rules: RaceRules };

export type CourseDetails = {
  name: string;
  area: Area;
  isCircuit: boolean;
  isOpen: boolean;
  isFree?: boolean;
  isStartAutomatic?: boolean;
  usesStops: boolean;
  laps: number;
  start: Point;
  startFacing?: number;
  finish?: Point;
  stops: Point[];
  closures: Point[];
  raceLength: number;
  setup: RaceSetup;
};

export type CourseLayout = Omit<CourseDetails, "setup">;

type TimesField = "bestTimes" | "openTimes" | "directTimes";
export type SavedCourse = CourseDetails & Record<TimesField, BestTimes> & { id: string; savedAt: string };

const STORAGE_KEY = "streetview-racer.courses";
const FORMAT_VERSION = 1;
export const TRAFFIC_LEVELS: readonly TrafficLevel[] = ["none", "light", "heavy"];
export const SPEED_CLASSES: readonly SpeedClass[] = ["street", "fast", "extreme"];
export const RACE_STYLES: readonly RaceStyle[] = SPEED_CLASSES.flatMap((speed) => TRAFFIC_LEVELS.map((traffic) => ({ speed, traffic })));

const TIMES_FIELDS: Record<RaceRules, TimesField> = { route: "bestTimes", open: "openTimes", direct: "directTimes" };

type Fields = Record<string, unknown>;

export type Companions = { makeRoom: () => boolean; forget: (courseId: string) => void };

const ALONE: Companions = { makeRoom: () => false, forget: () => undefined };

export class CourseStoreError extends Error {
  override name = "CourseStoreError";
}

export class CourseStore {
  readonly #storage: Storage;
  readonly #now: () => Date;
  readonly #companions: Companions;

  constructor(storage: Storage, now: () => Date = () => new Date(), companions: Companions = ALONE) {
    this.#storage = storage;
    this.#now = now;
    this.#companions = companions;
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
      directTimes: known?.directTimes ?? {},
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
    this.#companions.forget(id);
  }

  recordResult(id: string, { seconds, rules, ...style }: CourseResult): void {
    const courses = this.list();
    const course = findCourse(courses, id);
    const times = timesFor(course, rules);
    const key = timeKey(style);
    const improved = { ...times, [key]: Math.min(seconds, times[key] ?? Infinity) };
    const updated = checkCourse({ ...course, [TIMES_FIELDS[rules]]: improved });
    this.#write(courses.map((other) => (other.id === id ? updated : other)));
  }

  bestTime(id: string, style: RaceStyle, rules: RaceRules): number | undefined {
    const course = this.list().find((candidate) => candidate.id === id);
    return course && timesFor(course, rules)[timeKey(style)];
  }

  #write(courses: SavedCourse[]): void {
    try {
      this.#storage.setItem(STORAGE_KEY, JSON.stringify({ version: FORMAT_VERSION, courses }));
    } catch (error) {
      if (this.#companions.makeRoom()) return this.#write(courses);
      throw new CourseStoreError(fill(text.store.blocked, { detail: describe(error) }));
    }
  }
}

export function timeKey({ traffic, speed }: RaceStyle): TimeKey {
  return speed === "street" ? traffic : `${speed}-${traffic}`;
}

export function timesFor(course: SavedCourse, rules: RaceRules): BestTimes {
  return course[TIMES_FIELDS[rules]];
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
  const isFree = isOpen && fields.finish === undefined;
  return {
    id: readText(fields.id, `${path}.id`),
    name: readText(fields.name, `${path}.name`),
    savedAt: readText(fields.savedAt, `${path}.savedAt`),
    area: readArea(fields.area, `${path}.area`),
    isCircuit,
    isOpen,
    ...(isFree ? { isFree, isStartAutomatic: fields.isStartAutomatic === true } : {}),
    usesStops: fields.usesStops === undefined || readFlag(fields.usesStops, `${path}.usesStops`),
    laps: readPositive(fields.laps, `${path}.laps`),
    start: readPoint(fields.start, `${path}.start`),
    ...(fields.startFacing === undefined ? {} : { startFacing: readNumber(fields.startFacing, `${path}.startFacing`) }),
    ...(fields.finish === undefined ? {} : { finish: readPoint(fields.finish, `${path}.finish`) }),
    stops: readList(fields.stops, `${path}.stops`, readPoint),
    closures: readList(fields.closures, `${path}.closures`, readPoint),
    raceLength: readPositive(fields.raceLength, `${path}.raceLength`),
    setup: readSetup(fields.setup, `${path}.setup`),
    bestTimes: readBestTimes(fields.bestTimes, `${path}.bestTimes`),
    openTimes: readBestTimes(fields.openTimes ?? {}, `${path}.openTimes`),
    directTimes: readBestTimes(fields.directTimes ?? {}, `${path}.directTimes`),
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

export function readSetup(value: unknown, path: string): RaceSetup {
  const { traffic, speed = "street", rivals, carId, timeOfDay, horn } = readFields(value, path);
  const level = TRAFFIC_LEVELS.find((known) => known === traffic);
  if (!level) throw new Error(`${path}.traffic is not a traffic level`);
  const speedClass = SPEED_CLASSES.find((known) => known === speed);
  if (!speedClass) throw new Error(`${path}.speed is not a speed class`);
  const count = readNumber(rivals, `${path}.rivals`);
  if (count < 0) throw new Error(`${path}.rivals is negative`);
  const time = readTimeOfDay(timeOfDay);
  const hornId = readHorn(horn);
  return {
    traffic: level,
    speed: speedClass,
    rivals: count,
    carId: readText(carId, `${path}.carId`),
    ...(time === USUAL_TIME ? {} : { timeOfDay: time }),
    ...(hornId === USUAL_HORN ? {} : { horn: hornId }),
  };
}

function readBestTimes(value: unknown, path: string): BestTimes {
  const fields = readFields(value, path);
  const times: BestTimes = {};
  for (const key of RACE_STYLES.map(timeKey)) {
    if (fields[key] !== undefined) times[key] = readPositive(fields[key], `${path}.${key}`);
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
