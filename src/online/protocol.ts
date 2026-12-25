import controls from "../../config/controls.json";
import settings from "../../config/online.json";
import { readArea, readCourse, readPoint, readSetup, type SavedCourse } from "../course/course-store";
import { readHorn, type HornId } from "../course/horns";
import { readFields, readFlag, readList, readNumber, readText, type Fields } from "../course/read-fields";
import type { Anchor, RaceSetup, RunChoice, RunId } from "../course/types";
import type { Area } from "../geo/projection";
import type { ReplayStage } from "../replay/saved-replay";
import { findCar } from "../sim/cars";
import type { CrashRules } from "../sim/contacts";
import type { CourseAlert, DriveInput, RaceEvent, Racer, RacePhase, StyleView, VehicleState } from "../sim/types";
import type { RunView } from "../sim/timed-run";
import type { VehicleMemory } from "../sim/vehicle";
import type { Row } from "./rows";

export type Profile = { name: string; carId: string; horn: HornId; isReady: boolean };
export type PlayerCard = Profile & { id: number; isHost: boolean };
export type Cast = Pick<Racer, "id" | "name" | "carId" | "paint"> & { horn?: HornId };
export type RaceOrder = { race: number; seat: number; name: string; area: Area; stage: ReplayStage; setup: RaceSetup; cast: Cast[]; rules: CrashRules };
export type Links = { network: string[]; tailscale: string[]; path: string };
export type RoomState = { you: number; players: PlayerCard[]; area?: Area; isRacing: boolean; links?: Links };
export type OwnNews = {
  state: VehicleState;
  memory: VehicleMemory;
  style: StyleView;
  run?: RunView;
  cleanRun: number;
  lapTimes: readonly number[];
  courseAlert?: CourseAlert;
  isGoingWrongWay: boolean;
};
export type Tick = {
  race: number;
  step: number;
  phase: RacePhase;
  secondsToGo: number;
  time: number;
  worldTime: number;
  spare?: number;
  own: OwnNews;
  racers: Row[];
  traffic: Row[];
  events: RaceEvent[];
};
export type ClosedReason = "unknown-link" | "full" | "taken" | "host-left" | "port-busy";

export type FromServer =
  | ({ type: "room" } & RoomState)
  | { type: "prepare"; order: RaceOrder }
  | ({ type: "tick" } & Tick)
  | { type: "race-off"; problem?: string }
  | { type: "closed"; reason: ClosedReason };

export type RunStreets = Omit<RunChoice, "network" | "closedEdges"> & { closedEdges: number[] };
export type GameCall =
  | { type: "race"; course: SavedCourse; rules: CrashRules }
  | { type: "run"; game: RunId; streets: RunStreets; seed: number; rules: CrashRules };

export type ToServer =
  | GameCall
  | ({ type: "profile" } & Profile)
  | { type: "area"; area: Area }
  | { type: "race-off" }
  | { type: "ready"; race: number }
  | { type: "drive"; race: number; from: number; steps: number; input: DriveInput }
  | { type: "respawn" };

const { nameLength, input: limits } = settings;
const { furthestLock } = controls.sensitivity;
const PEDAL_GRAIN = 1000;
const RUN_IDS: readonly RunId[] = ["rush", "derby", "free"];

export function parseFromServer(text: string): FromServer | undefined {
  return parseJson(text) as FromServer | undefined;
}

export function readToServer(text: string): ToServer {
  const fields = readFields(parseJson(text), "message");
  switch (fields.type) {
    case "profile":
      return { type: "profile", ...readProfile(fields) };
    case "area":
      return { type: "area", area: readArea(fields.area, "area") };
    case "race":
      return { type: "race", course: readCourse(fields.course, "course"), rules: readRules(fields.rules) };
    case "run":
      return { type: "run", game: readGame(fields.game), streets: readStreets(fields.streets), seed: readNumber(fields.seed, "seed"), rules: readRules(fields.rules) };
    case "ready":
      return { type: "ready", race: readNumber(fields.race, "race") };
    case "drive":
      return readDrive(fields);
    case "race-off":
    case "respawn":
      return { type: fields.type };
    default:
      throw new Error(`"${String(fields.type)}" is not a message this game knows`);
  }
}

export function roundInput(input: DriveInput): DriveInput {
  const round = (value: number) => Math.round(value * PEDAL_GRAIN) / PEDAL_GRAIN;
  return { ...input, throttle: round(input.throttle), brake: round(input.brake), steer: round(input.steer) };
}

function readProfile({ name, carId, horn, isReady }: Fields): Profile {
  return {
    name: readText(name, "name").trim().slice(0, nameLength),
    carId: findCar(readText(carId, "carId")).id,
    horn: readHorn(horn),
    isReady: readFlag(isReady, "isReady"),
  };
}

function readGame(value: unknown): RunId {
  const game = RUN_IDS.find((known) => known === value);
  if (!game) throw new Error(`"${String(value)}" is not a game to start this way`);
  return game;
}

function readStreets(value: unknown): RunStreets {
  const { area, setup, closedEdges, start, startHeading } = readFields(value, "streets");
  return {
    area: readArea(area, "streets.area"),
    setup: readSetup(setup, "streets.setup"),
    closedEdges: readList(closedEdges, "streets.closedEdges", readNumber),
    ...(start === undefined ? {} : { start: readAnchor(start, "streets.start") }),
    ...(startHeading === undefined ? {} : { startHeading: readNumber(startHeading, "streets.startHeading") < 0 ? -1 : 1 }),
  };
}

function readAnchor(value: unknown, path: string): Anchor {
  const { edgeId, s } = readFields(value, path);
  return { ...readPoint(value, path), edgeId: readNumber(edgeId, `${path}.edgeId`), s: readNumber(s, `${path}.s`) };
}

function readRules(value: unknown): CrashRules {
  const { canWreck, bouncesOffCars, takesDamage } = readFields(value, "rules");
  return {
    canWreck: readFlag(canWreck, "rules.canWreck"),
    bouncesOffCars: readFlag(bouncesOffCars, "rules.bouncesOffCars"),
    takesDamage: readFlag(takesDamage, "rules.takesDamage"),
  };
}

function readDrive({ race, from, steps, input }: Fields): ToServer {
  const { throttle, brake, steer, eBrake, boost, horn } = readFields(input, "input");
  return {
    type: "drive",
    race: readNumber(race, "race"),
    from: Math.round(readNumber(from, "from")),
    steps: Math.round(readBetween(steps, "steps", 1, limits.mostStepsPerMessage)),
    input: {
      throttle: readBetween(throttle, "throttle", 0, 1),
      brake: readBetween(brake, "brake", 0, 1),
      steer: readBetween(steer, "steer", -furthestLock, furthestLock),
      eBrake: readFlag(eBrake, "eBrake"),
      boost: readFlag(boost, "boost"),
      horn: readFlag(horn, "horn"),
    },
  };
}

function readBetween(value: unknown, path: string, low: number, high: number): number {
  const number = readNumber(value, path);
  if (number < low || number > high) throw new Error(`${path} is not between ${low} and ${high}`);
  return number;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
