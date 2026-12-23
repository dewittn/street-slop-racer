import text from "../../config/text/app.json";
import rushText from "../../config/text/rush.json";
import { RaceAudio } from "../audio/race-audio";
import { planRivalRoutes } from "../course/rival-routes";
import type { RaceRequest } from "../course/types";
import { Controls, type MenuAction } from "../input/controls";
import { MenuNavigation } from "../input/menu-navigation";
import type { Sharpness } from "../render/race/picture/sharpness";
import { RaceRenderer } from "../render/race/race-renderer";
import { Race } from "../sim/race";
import { RushRun, type RushScore } from "../sim/rush-run";
import type { SettingsStore } from "../settings/settings-store";
import { StreetGuide } from "../sim/street-guide";
import type { RaceEvent } from "../sim/types";
import { el } from "../ui/dom";
import { RaceHud } from "../ui/hud/race-hud";
import type { RushRecord } from "../ui/hud/rush-results";
import type { LoadedCity } from "./city-loader";
import { SlowMotion } from "./slow-motion";

export type BestResult = { seconds: number; isNew: boolean };
export type RushHandlers = { onOver: (score: Readonly<RushScore>) => RushRecord | undefined; onSameCorners: () => void };
export type RaceSessionOptions = {
  root: HTMLElement;
  request: RaceRequest;
  loaded: LoadedCity;
  settings: SettingsStore;
  sharpness: Sharpness;
  isDemo: boolean;
  onFinish: (seconds: number) => BestResult | undefined;
  onRestart: () => void;
  onQuit: () => void;
  rush?: RushHandlers;
};

const MAX_FRAME_SECONDS = 0.1;
const RESULTS_DELAY_SECONDS = 2.2;
const CRASH_RUMBLE_MS = 260;
const ALERT_RUMBLE = { strength: 0.5, milliseconds: 180 };
const TAKEDOWN_RUMBLE = { strength: 0.8, milliseconds: 320 };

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
  readonly #rush?: RushRun;
  readonly #onResize = () => this.#renderer.resize();
  readonly #onHide = () => {
    if (document.hidden) this.#setPaused(true);
  };
  #frameRequest = 0;
  #lastFrameAt = 0;
  #isPaused = false;
  #sinceFinish = 0;
  #hasResults = false;

  constructor(options: RaceSessionOptions) {
    this.#options = options;
    const { root, request, loaded, settings, sharpness, onRestart, onQuit } = options;
    const { route, setup, draft, network } = request;
    const canvas = el("canvas");
    const hudRoot = el("div");
    root.replaceChildren(canvas, hudRoot, el("p", { class: "race-credit", text: text.attribution }));
    const rivalRoutes = route.isOpen ? planRivalRoutes(network, draft, setup.rivals) : [];
    const course = { city: loaded.city, route, rivalRoutes, closedEdges: draft.closedEdges };
    this.race = new Race({ ...course, setup, playerName: text.playerName });
    const guide = new StreetGuide(loaded.city, draft.closedEdges);
    guide.update(this.race.player.vehicle);
    this.#guide = guide;
    this.#renderer = new RaceRenderer(canvas, { city: loaded.city, route, scenery: loaded.view, race: this.race, guide, sharpness });
    this.#rush = request.rush && new RushRun(request.rush, setup.speed);
    const menu = { onResume: () => this.#setPaused(false), onRestart, onQuit, restartLabel: this.#rush && rushText.results.restart };
    this.#hud = new RaceHud(hudRoot, { city: loaded.city, route, closedEdges: draft.closedEdges, guide, settings, rush: this.#rush, ...menu });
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
    if (this.#isPaused || this.#hasResults) this.#menus.update();
    if (this.#isPaused) return;

    this.#renderer.keepPace(sinceLastFrame);
    this.race.canWreck = this.#options.settings.wallCrashes;
    const raceDt = this.#slowMotion.scale(dt);
    const events = this.#followRush(this.race.update(raceDt, this.#options.isDemo ? this.race.demoInput(raceDt) : input));
    this.#slowMotion.watch(events);
    this.#rumble(events);
    if (!this.race.player.isWrecked) this.#guide.update(this.race.player.vehicle);
    this.#renderer.frame(raceDt, events);
    this.#hud.update(this.race, events, dt);
    this.#audio.update(this.race, events, dt);
    this.#showResultsWhenDone(dt);
  };

  #followRush(events: RaceEvent[]): RaceEvent[] {
    if (!this.#rush) return events;
    const news = this.#rush.follow(this.race, events);
    if (this.#rush.isOver) this.race.stopPlayer();
    const { route } = this.#options.request;
    this.#guide.wanted = route.gates.at(this.race.player.nextGate)?.corner?.streets ?? [];
    return news;
  }

  #showResultsWhenDone(dt: number): void {
    const { player, phase } = this.race;
    if (phase !== "finished" || player.finishTime === undefined || this.#hasResults) return;
    this.#sinceFinish += dt;
    if (this.#sinceFinish < RESULTS_DELAY_SECONDS) return;
    this.#hasResults = true;
    const { rush, onFinish } = this.#options;
    if (this.#rush && rush) this.#hud.showRushResults(this.#rush, rush.onSameCorners, rush.onOver(this.#rush.score));
    else this.#hud.showResults(this.race, onFinish(player.finishTime));
  }

  #handleAction(action: MenuAction): void {
    const actions: Record<MenuAction, () => void> = {
      pause: () => this.#setPaused(!this.#isPaused),
      camera: () => this.#renderer.cycleCamera(),
      respawn: () => this.race.respawnPlayer(),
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
      if (event.type === "corner") this.#controls.rumble(ALERT_RUMBLE.strength, ALERT_RUMBLE.milliseconds);
      if (event.type === "takedown" && event.isByPlayer) this.#controls.rumble(TAKEDOWN_RUMBLE.strength, TAKEDOWN_RUMBLE.milliseconds);
      if (event.type === "course-alert") this.#controls.rumble(ALERT_RUMBLE.strength, ALERT_RUMBLE.milliseconds);
    }
  }
}
