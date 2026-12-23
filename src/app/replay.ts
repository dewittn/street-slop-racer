import settings from "../../config/replay.json";
import type { RaceAudio } from "../audio/race-audio";
import { ReplayInput, type ReplayAction } from "../input/replay-input";
import type { RaceRenderer } from "../render/race/race-renderer";
import { ReplayCamera } from "../render/race/replay-camera";
import { Director } from "../replay/director";
import type { Film } from "../replay/film";
import { FilmMaker } from "../replay/film-maker";
import { FilmView } from "../replay/film-view";
import { findHighlights } from "../replay/highlights";
import { Playback } from "../replay/playback";
import { PlayerPath } from "../replay/player-path";
import type { RaceTape } from "../replay/race-tape";
import { ShotPlan } from "../replay/shot-plan";
import { poseFor } from "../replay/shots";
import { Sight } from "../replay/sight";
import type { Race } from "../sim/race";
import type { RaceEvent } from "../sim/types";
import { FilmingCard, ReplayPanel } from "../ui/replay/replay-panel";
import type { LoadedCity } from "./city-loader";
import { PhotoMode } from "./photo-mode";
import { SlowMotion } from "./slow-motion";

const { warmUpSeconds, warmUpStep, refillBeyondM, sliceMs } = settings.playback;

export type ReplayOptions = {
  root: HTMLElement;
  tape: RaceTape;
  race: Race;
  loaded: LoadedCity;
  renderer: RaceRenderer;
  audio: RaceAudio;
  onLeave: () => void;
};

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

class Screening {
  readonly #options: ReplayOptions;
  readonly #view: FilmView;
  readonly #path: PlayerPath;
  readonly #sight: Sight;
  readonly #plan: ShotPlan;
  readonly #playback: Playback;
  readonly #camera = new ReplayCamera();
  readonly #slowMotion = new SlowMotion();
  readonly #panel: ReplayPanel;
  readonly #raceStart: number;
  #photo?: PhotoMode;
  #filledAt = { x: Infinity, z: Infinity };

  constructor(film: Film, options: ReplayOptions) {
    this.#options = options;
    this.#view = new FilmView(film);
    this.#path = new PlayerPath(film);
    this.#sight = new Sight(options.loaded.city);
    this.#raceStart = film.events.find(({ event }) => event.type === "go")?.at ?? film.startsAt;
    const startsAt = Math.max(film.startsAt, this.#raceStart - settings.film.leadInSeconds);
    this.#playback = new Playback({ startsAt, endsAt: film.endsAt });
    this.#plan = new ShotPlan(new Director(this.#path, this.#sight, startsAt));
    this.#panel = new ReplayPanel({
      onAction: (action) => this.act(action),
      onSeek: (share) => this.#playback.seek(share),
    });
    this.#panel.mark(
      findHighlights(this.#path)
        .filter(({ kind }) => kind !== "start" && kind !== "finish")
        .map(({ kind, at }) => ({ kind, share: (at - startsAt) / (film.endsAt - startsAt) })),
    );
    options.root.append(this.#panel.element);
    options.renderer.perform(this.#view, this.#camera.camera);
  }

  act(action: ReplayAction, device?: "keyboard" | "gamepad"): void {
    if (this.#photo) return;
    const playback = this.#playback;
    const actions: Record<ReplayAction, () => void> = {
      pause: () => playback.togglePause(),
      back: () => playback.skip(-1),
      ahead: () => playback.skip(1),
      slower: () => playback.changeSpeed(-1),
      faster: () => playback.changeSpeed(1),
      camera: () => this.#plan.next(),
      photo: () => this.#openPhoto(device),
      leave: () => this.#options.onLeave(),
    };
    if (device) this.#panel.useDevice(device);
    actions[action]();
  }

  pause(): void {
    this.#playback.isPaused = true;
    this.#options.audio.setPaused(true);
  }

  frame(dt: number): void {
    if (this.#photo) {
      this.#photo.frame(dt);
      return;
    }
    const { renderer, audio } = this.#options;
    if (this.#playback.takeJump()) this.#catchUp();
    const isTv = this.#plan.choice === "tv" && this.#playback.isNormalSpeed;
    const step = this.#playback.advance(isTv ? this.#slowMotion.scale(dt) : dt);
    const events = this.#view.advanceTo(this.#playback.time);
    this.#slowMotion.watch(events);
    this.#pointCamera();
    renderer.frame(step, events);
    this.#sound(audio, events, dt);
    const { share, speed, isPaused, time } = this.#playback;
    this.#panel.update({ share, speed, isPaused, seconds: Math.max(0, time - this.#raceStart), camera: this.#plan.choice }, dt);
  }

  dispose(): void {
    this.#photo?.dispose();
    this.#panel.dispose();
  }

  #openPhoto(device: "keyboard" | "gamepad" = "keyboard"): void {
    this.pause();
    this.#panel.setHidden(true);
    this.#photo = new PhotoMode({
      root: this.#options.root,
      renderer: this.#options.renderer,
      camera: this.#camera,
      sight: this.#sight,
      centre: { ...this.#view.player.vehicle },
      device,
      onLeave: () => {
        this.#photo?.dispose();
        this.#photo = undefined;
        this.#panel.setHidden(false);
      },
    });
  }

  #sound(audio: RaceAudio, events: readonly RaceEvent[], dt: number): void {
    const { x, y, z } = this.#view.player.vehicle;
    const { position } = this.#camera.camera;
    audio.setPaused(this.#playback.isPaused);
    audio.listenFrom(Math.hypot(position.x - x, position.y - y, position.z - z));
    if (!this.#playback.isPaused) audio.update(this.#view, events, dt);
  }

  #pointCamera(): void {
    const { time } = this.#playback;
    const shot = this.#plan.shotAt(time);
    this.#camera.point(poseFor(shot, this.#path, time, (point) => this.#sight.groundAt(point)), shot.kind, time);
  }

  #catchUp(): void {
    const { renderer, loaded } = this.#options;
    const { time, startsAt } = this.#playback;
    const { x, z } = this.#path.at(time);
    if (Math.hypot(x - this.#filledAt.x, z - this.#filledAt.z) > refillBeyondM) {
      loaded.view.moveTo({ x, z });
      this.#filledAt = { x, z };
    }
    this.#pointCamera();
    renderer.clear();
    this.#view.show(Math.max(startsAt, time - warmUpSeconds));
    while (this.#view.worldTime < time - warmUpStep) renderer.rehearse(warmUpStep, this.#view.advanceTo(this.#view.worldTime + warmUpStep));
    renderer.settle(warmUpSeconds);
  }
}
