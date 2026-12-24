import text from "../../config/text/app.json";
import { RaceAudio } from "../audio/race-audio";
import type { SoundCard } from "../audio/sound-card";
import { readTimeOfDay } from "../course/time-of-day";
import type { Route } from "../course/types";
import { Controls } from "../input/controls";
import { ReplayInput } from "../input/replay-input";
import { moodFor } from "../render/mood";
import type { Sharpness } from "../render/race/picture/sharpness";
import { RaceRenderer } from "../render/race/race-renderer";
import type { Film } from "../replay/film";
import { FilmView } from "../replay/film-view";
import type { SavedReplay } from "../replay/saved-replay";
import type { SettingsStore } from "../settings/settings-store";
import { signalFor } from "../sim/horn";
import { StreetGuide } from "../sim/street-guide";
import { el } from "../ui/dom";
import { MuteBadge } from "../ui/mute-badge";
import type { LoadedCity } from "./city-loader";
import { Screening } from "./screening";

export type CinemaOptions = {
  root: HTMLElement;
  replay: Pick<SavedReplay, "setup">;
  film: Film;
  route: Route;
  closedEdges: ReadonlySet<number>;
  loaded: LoadedCity;
  settings: SettingsStore;
  sharpness: Sharpness;
  soundCard: SoundCard;
  onLeave: () => void;
};

const MAX_FRAME_SECONDS = 0.1;

export class Cinema {
  readonly #root: HTMLElement;
  readonly #renderer: RaceRenderer;
  readonly #audio: RaceAudio;
  readonly #controls: Controls;
  readonly #input: ReplayInput;
  readonly #screening: Screening;
  readonly #muteBadge: MuteBadge;
  readonly #onResize = () => this.#renderer.resize();
  readonly #onHide = () => {
    if (document.hidden) this.#screening.pause();
  };
  #frameRequest = 0;
  #lastFrameAt = 0;

  constructor({ root, replay: { setup }, film, route, closedEdges, loaded, settings, sharpness, soundCard, onLeave }: CinemaOptions) {
    this.#root = root;
    const canvas = el("canvas");
    this.#muteBadge = new MuteBadge(settings);
    root.replaceChildren(canvas, this.#muteBadge.element, el("p", { class: "race-credit", text: text.attribution }));
    const { city, view: scenery } = loaded;
    const guide = new StreetGuide(city, closedEdges);
    const mood = moodFor(readTimeOfDay(setup.timeOfDay));
    this.#renderer = new RaceRenderer(canvas, { city, route, scenery, race: new FilmView(film), guide, mood, sharpness });
    this.#audio = new RaceAudio(soundCard, signalFor(setup), settings);
    this.#screening = new Screening(film, { root, loaded, renderer: this.#renderer, audio: this.#audio, onLeave });
    this.#input = new ReplayInput(window, (action, device) => this.#screening.act(action, device));
    this.#controls = new Controls(window, (action) => {
      if (action === "mute") settings.toggleSound();
      return action === "mute";
    });
    window.addEventListener("resize", this.#onResize);
    document.addEventListener("visibilitychange", this.#onHide);
  }

  start(): void {
    this.#audio.resume();
    this.#lastFrameAt = performance.now();
    this.#frameRequest = requestAnimationFrame(this.#frame);
  }

  dispose(): void {
    cancelAnimationFrame(this.#frameRequest);
    window.removeEventListener("resize", this.#onResize);
    document.removeEventListener("visibilitychange", this.#onHide);
    for (const part of [this.#screening, this.#input, this.#controls, this.#audio, this.#muteBadge, this.#renderer]) part.dispose();
    this.#root.replaceChildren();
  }

  readonly #frame = (now: number): void => {
    this.#frameRequest = requestAnimationFrame(this.#frame);
    const sinceLastFrame = (now - this.#lastFrameAt) / 1000;
    this.#lastFrameAt = now;
    this.#input.poll();
    this.#renderer.keepPace(sinceLastFrame);
    this.#screening.frame(Math.min(MAX_FRAME_SECONDS, sinceLastFrame));
  };
}
