import settings from "../../../config/map.json";
import { readSetup, type CourseStore } from "../../course/course-store";
import type { RaceSetup, SpeedClass, TrafficLevel } from "../../course/types";
import { findCar } from "../../sim/cars";
import { FIRST_WITHOUT_COURSE, GAMES, type Game, type GameId } from "./games";

const STORAGE_KEY = "streetview-racer.last-setup";
const { traffic, speed, rivals, carId } = settings.defaults;
const USUAL_SETUP: RaceSetup = { traffic: traffic as TrafficLevel, speed: speed as SpeedClass, rivals, carId };

export class RaceChoices {
  readonly #storage: Storage;
  #picked: RaceSetup;
  gameId: GameId = "race";

  constructor(storage: Storage, courses: Pick<CourseStore, "list">) {
    this.#storage = storage;
    this.#picked = readLastSetup(storage, courses);
  }

  get game(): Game {
    return GAMES[this.gameId];
  }

  get setup(): RaceSetup {
    return this.game.setupFor(this.#picked);
  }

  change(changes: Partial<RaceSetup>): void {
    this.#picked = { ...this.#picked, ...changes };
    this.#storage.setItem(STORAGE_KEY, JSON.stringify(this.#picked));
  }

  playWithoutCourse(): void {
    if (this.game.startsOn === "course") this.gameId = FIRST_WITHOUT_COURSE;
  }
}

function readLastSetup(storage: Storage, courses: Pick<CourseStore, "list">): RaceSetup {
  const stored = storage.getItem(STORAGE_KEY);
  try {
    const setup = stored === null ? courses.list()[0]?.setup : readSetup(JSON.parse(stored), "setup");
    if (!setup) return USUAL_SETUP;
    findCar(setup.carId);
    return setup;
  } catch {
    return USUAL_SETUP;
  }
}
