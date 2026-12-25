import settings from "../../../config/map.json";
import { readSetup, type CourseStore } from "../../course/course-store";
import type { GameId, RaceSetup, SpeedClass, TrafficLevel } from "../../course/types";
import { findCar } from "../../sim/cars";
import { GAME_IDS, GAMES, type Game } from "./games";

const SETUP_KEY = "streetview-racer.last-setup";
const GAME_KEY = "streetview-racer.last-game";
const { traffic, speed, rivals, carId } = settings.defaults;
const USUAL_SETUP: RaceSetup = { traffic: traffic as TrafficLevel, speed: speed as SpeedClass, rivals, carId };

export class RaceChoices {
  readonly #storage: Storage;
  #picked: RaceSetup;
  #gameId: GameId;

  constructor(storage: Storage, courses: Pick<CourseStore, "list">) {
    this.#storage = storage;
    this.#picked = readLastSetup(storage, courses);
    this.#gameId = GAME_IDS.find((id) => id === storage.getItem(GAME_KEY)) ?? "race";
  }

  get gameId(): GameId {
    return this.#gameId;
  }

  set gameId(gameId: GameId) {
    this.#gameId = gameId;
    this.#remember(GAME_KEY, gameId);
  }

  get game(): Game {
    return GAMES[this.#gameId];
  }

  get setup(): RaceSetup {
    return this.game.setupFor(this.#picked);
  }

  change(changes: Partial<RaceSetup>): void {
    this.#picked = { ...this.#picked, ...changes };
    this.#remember(SETUP_KEY, JSON.stringify(this.#picked));
  }

  #remember(key: string, value: string): void {
    try {
      this.#storage.setItem(key, value);
    } catch {
      return;
    }
  }
}

function readLastSetup(storage: Storage, courses: Pick<CourseStore, "list">): RaceSetup {
  const stored = storage.getItem(SETUP_KEY);
  try {
    const setup = stored === null ? courses.list()[0]?.setup : readSetup(JSON.parse(stored), "setup");
    if (!setup) return USUAL_SETUP;
    findCar(setup.carId);
    return setup;
  } catch {
    return USUAL_SETUP;
  }
}
