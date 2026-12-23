import text from "../../config/text/app.json";
import { RaceAudio } from "../audio/race-audio";
import { planRivalRoutes } from "../course/rival-routes";
import type { RaceRequest } from "../course/types";
import type { Ghost, GhostRun } from "../ghost/ghost-run";
import { Controls, type MenuAction } from "../input/controls";
import { MenuNavigation } from "../input/menu-navigation";
import type { Sharpness } from "../render/race/picture/sharpness";
import { RaceRenderer } from "../render/race/race-renderer";
import { RaceTape } from "../replay/race-tape";
import { Race } from "../sim/race";
import type { SettingsStore } from "../settings/settings-store";
import { StreetGuide } from "../sim/street-guide";
import type { RaceEvent } from "../sim/types";
import { el } from "../ui/dom";
import { RaceHud } from "../ui/hud/race-hud";
import { BestRun } from "./best-run";
import type { LoadedCity } from "./city-loader";
import { Replay } from "./replay";
import { SlowMotion } from "./slow-motion";

export type BestResult = { seconds: number; isNew: boolean };
export type RaceSessionOptions = {
  root: HTMLElement;
  request: RaceRequest;
  loaded: LoadedCity;
  settings: SettingsStore;
  sharpness: Sharpness;
  isDemo: boolean;
  ghost?: GhostRun;
  onFinish: (seconds: number, run?: Ghost) => BestResult | undefined;
  onRestart: () => void;
  onQuit: () => void;
};

const MAX_FRAME_SECONDS = 0.1;
const RESULTS_DELAY_SECONDS = 2.2;
const CRASH_RUMBLE_MS = 260;
const ALERT_RUMBLE = { strength: 0.5, milliseconds: 180 };

export class RaceSession {
  readonly race: Race;
  readonly #options: RaceSessionOptions;
  readonly #renderer: RaceRenderer;
  readonly #hud: RaceHud;
  readonly #guide: StreetGuide;
  readonly #audio = new RaceAudio();
  readonly #controls: Controls;
  readonly #menus: MenuNavigation;
  readonly #slowMotion = new SlowMotion();
  readonly #bestRun: BestRun;
  readonly #tape: RaceTape;
  readonly #makeRace: () => Race;
  readonly #onResize = () => this.#renderer.resize();
  readonly #onHide = () => {
    if (!document.hidden) return;
    this.#setPaused(true);
    this.#replay?.pause();
  };
  #frameRequest = 0;
  #lastFrameAt = 0;
  #isPaused = false;
  #sinceFinish = 0;
  #hasResults = false;
  #replay?: Replay;

  constructor(options: RaceSessionOptions) {
    this.#options = options;
    const { root, request, loaded, settings, sharpness, onRestart, onQuit } = options;
    const { route, setup, draft, network } = request;
    const canvas = el("canvas");
    const hudRoot = el("div");
    root.replaceChildren(canvas, hudRoot, el("p", { class: "race-credit", text: text.attribution }));
    const rivalRoutes = route.isOpen ? planRivalRoutes(network, draft, setup.rivals) : [];
    const course = { city: loaded.city, route, rivalRoutes, closedEdges: draft.closedEdges };
    this.#makeRace = () => new Race({ ...course, setup, playerName: text.playerName });
    this.race = this.#makeRace();
    this.#tape = new RaceTape(options.isDemo);
    this.#bestRun = new BestRun(options.ghost, route);
    const guide = new StreetGuide(loaded.city, draft.closedEdges);
    guide.update(this.race.player.vehicle);
    this.#guide = guide;
    this.#renderer = new RaceRenderer(canvas, { city: loaded.city, route, scenery: loaded.view, race: this.race, guide, sharpness, ghostCarId: this.#bestRun.carId });
    const onResume = () => this.#setPaused(false);
    this.#hud = new RaceHud(hudRoot, { city: loaded.city, route, closedEdges: draft.closedEdges, guide, settings, onResume, onRestart, onQuit });
    this.#controls = new Controls(window, (action) => this.#handleAction(action));
    this.#menus = new MenuNavigation(hudRoot);
    window.addEventListener("resize", this.#onResize);
    document.addEventListener("visibilitychange", this.#onHide);
  }

  start(): void {
    void this.#audio.resume();
    this.#lastFrameAt = performance.now();
    this.#frameRequest = requestAnimationFrame(this.#frame);
  }

  dispose(): void {
    cancelAnimationFrame(this.#frameRequest);
    window.removeEventListener("resize", this.#onResize);
    document.removeEventListener("visibilitychange", this.#onHide);
    this.#replay?.dispose();
    for (const part of [this.#controls, this.#menus, this.#audio, this.#hud, this.#renderer]) part.dispose();
    this.#options.root.replaceChildren();
  }

  readonly #frame = (now: number): void => {
    this.#frameRequest = requestAnimationFrame(this.#frame);
    const sinceLastFrame = (now - this.#lastFrameAt) / 1000;
    const dt = Math.min(MAX_FRAME_SECONDS, sinceLastFrame);
    this.#lastFrameAt = now;
    const input = this.#controls.read(dt, this.#options.settings.steering);
    this.#hud.usesGamepad = this.#controls.usesGamepad;
    if (!this.#replay && (this.#isPaused || this.#hasResults)) this.#menus.update();
    if (this.#replay) {
      this.#renderer.keepPace(sinceLastFrame);
      this.#replay.frame(dt);
      return;
    }
    if (this.#isPaused) return;

    this.#renderer.keepPace(sinceLastFrame);
    this.race.canWreck = this.#options.settings.wallCrashes;
    const raceDt = this.#slowMotion.scale(dt);
    const events = this.#tape.drive(this.race, raceDt, input);
    this.#slowMotion.watch(events);
    this.#rumble(events);
    this.#bestRun.update(this.race, events, this.#options.settings.ghost);
    if (!this.race.player.isWrecked) this.#guide.update(this.race.player.vehicle);
    this.#renderer.frame(raceDt, events, this.#bestRun.pose);
    this.#hud.update(this.race, events, dt, this.#bestRun);
    this.#audio.update(this.race, events, dt);
    this.#showResultsWhenDone(dt);
  };

  #showResultsWhenDone(dt: number): void {
    const { player, phase } = this.race;
    if (phase !== "finished" || player.finishTime === undefined || this.#hasResults) return;
    this.#sinceFinish += dt;
    if (this.#sinceFinish < RESULTS_DELAY_SECONDS) return;
    this.#hasResults = true;
    const best = this.#options.onFinish(player.finishTime, this.#bestRun.record(this.race));
    this.#hud.showResults(this.race, { best, onReplay: this.#tape.isCutShort ? undefined : () => this.#watchReplay() });
  }

  #watchReplay(): void {
    if (this.#replay) return;
    this.#hud.setHidden(true);
    this.#replay = new Replay({
      root: this.#options.root,
      tape: this.#tape,
      race: this.#makeRace(),
      loaded: this.#options.loaded,
      renderer: this.#renderer,
      audio: this.#audio,
      onLeave: () => this.#leaveReplay(),
    });
  }

  #leaveReplay(): void {
    this.#replay?.dispose();
    this.#replay = undefined;
    this.#options.loaded.view.moveTo(this.race.player.vehicle);
    this.#renderer.perform(this.race);
    this.#audio.listenFrom(0);
    this.#audio.setPaused(false);
    this.#hud.setHidden(false);
  }

  #handleAction(action: MenuAction): void {
    if (this.#replay && action !== "mute") return;
    const actions: Record<MenuAction, () => void> = {
      pause: () => this.#setPaused(!this.#isPaused),
      camera: () => this.#renderer.cycleCamera(),
      respawn: () => this.#tape.respawn(this.race),
      mute: () => this.#audio.toggleMute(),
    };
    actions[action]();
  }

  #setPaused(isPaused: boolean): void {
    if (this.#hasResults || isPaused === this.#isPaused) return;
    this.#isPaused = isPaused;
    this.#hud.setPaused(isPaused);
    this.#audio.setPaused(isPaused);
  }

  #rumble(events: readonly RaceEvent[]): void {
    for (const event of events) {
      if (event.type === "crash" && event.isPlayer) this.#controls.rumble(event.severity, CRASH_RUMBLE_MS);
      if (event.type === "landing" && event.isPlayer) this.#controls.rumble(Math.min(1, event.airTime), CRASH_RUMBLE_MS / 2);
      if (event.type === "course-alert") this.#controls.rumble(ALERT_RUMBLE.strength, ALERT_RUMBLE.milliseconds);
    }
  }
}
