import physics from "../../config/physics.json";
import settings from "../../config/replay.json";
import type { Race } from "../sim/race";
import type { RaceEvent } from "../sim/types";
import { Film } from "./film";
import { TapeDeck, type RaceTape } from "./race-tape";

const { stepsPerFrame, fullRateSeconds } = settings.film;

export class FilmMaker {
  readonly film: Film;
  readonly #deck: TapeDeck;
  readonly #stepsPerFrame: number;
  readonly #steps: number;
  #stepsDone = 0;
  #unseen: RaceEvent[] = [];

  constructor(tape: RaceTape, race: Race) {
    this.#deck = new TapeDeck(tape, race);
    this.#steps = tape.steps;
    this.#stepsPerFrame = stepsPerFrame * Math.max(1, Math.ceil(tape.seconds / fullRateSeconds));
    const frames = Math.floor(tape.steps / this.#stepsPerFrame) + 1;
    this.film = new Film(race, frames, this.#stepsPerFrame * physics.stepSeconds);
    this.film.shoot(race);
  }

  get share(): number {
    return this.#steps === 0 ? 1 : this.#stepsDone / this.#steps;
  }

  shootFrame(): boolean {
    const { race } = this.#deck;
    for (let i = 0; i < this.#stepsPerFrame; i++) {
      const events = this.#deck.step();
      if (!events) return false;
      this.#stepsDone++;
      this.#unseen.push(...events);
    }
    this.film.shoot(race);
    this.film.note(this.film.endsAt, this.#unseen);
    this.#unseen = [];
    return true;
  }
}
