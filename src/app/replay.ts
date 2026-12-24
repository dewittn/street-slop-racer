import settings from "../../config/replay.json";
import { ReplayInput } from "../input/replay-input";
import { FilmMaker } from "../replay/film-maker";
import type { RaceTape } from "../replay/race-tape";
import type { Race } from "../sim/race";
import { FilmingCard } from "../ui/replay/replay-panel";
import { Screening, type ScreeningOptions } from "./screening";

const { sliceMs } = settings.playback;

export type ReplayOptions = ScreeningOptions & { tape: RaceTape; race: Race };

export class Replay {
  readonly #options: ReplayOptions;
  readonly #maker: FilmMaker;
  readonly #card = new FilmingCard();
  readonly #input: ReplayInput;
  #screening?: Screening;

  constructor(options: ReplayOptions) {
    this.#options = options;
    this.#maker = new FilmMaker(options.tape, options.race);
    this.#input = new ReplayInput(window, (action, device) => {
      if (this.#screening) this.#screening.act(action, device);
      else if (action === "leave") options.onLeave();
    });
    options.audio.setPaused(true);
    options.root.append(this.#card.element);
  }

  frame(dt: number): void {
    this.#input.poll();
    if (this.#screening) this.#screening.frame(dt);
    else this.#shoot();
  }

  pause(): void {
    this.#screening?.pause();
  }

  dispose(): void {
    this.#input.dispose();
    this.#card.element.remove();
    this.#screening?.dispose();
  }

  #shoot(): void {
    const endsAt = performance.now() + sliceMs;
    while (performance.now() < endsAt) {
      if (this.#maker.shootFrame()) continue;
      this.#card.element.remove();
      this.#screening = new Screening(this.#maker.film, this.#options);
      return;
    }
    this.#card.show(this.#maker.share);
  }
}
