import text from "../../config/text/app.json";
import mapText from "../../config/text/big-map.json";
import raceText from "../../config/text/race.json";
import rushText from "../../config/text/rush.json";
import { RaceAudio } from "../audio/race-audio";
import type { SoundCard } from "../audio/sound-card";
import type { DerbyRecord } from "../course/derby-scores";
import { planRivalRoutes } from "../course/rival-routes";
import type { RushRecord } from "../course/rush-scores";
import { readTimeOfDay } from "../course/time-of-day";
import type { RaceRequest } from "../course/types";
import type { Ghost, GhostRun } from "../ghost/ghost-run";
import { Controls, type MenuAction } from "../input/controls";
import { MenuNavigation } from "../input/menu-navigation";
import { Trip } from "../navigation/trip";
import { moodFor } from "../render/mood";
import type { Sharpness } from "../render/race/picture/sharpness";
import { RaceRenderer } from "../render/race/race-renderer";
import type { Film } from "../replay/film";
import { RaceTape } from "../replay/race-tape";
import type { ReplayResult } from "../replay/saved-replay";
import { DerbyRun, type DerbyScore } from "../sim/derby-run";
import { signalFor } from "../sim/horn";
import { Race } from "../sim/race";
import { RushRun, type RushScore } from "../sim/rush-run";
import type { SettingsStore } from "../settings/settings-store";
import { StreetGuide } from "../sim/street-guide";
import type { RaceEvent } from "../sim/types";
import { BigMap } from "../ui/big-map/big-map";
import { el } from "../ui/dom";
import { RaceHud } from "../ui/hud/race-hud";
import { MuteBadge } from "../ui/mute-badge";
import { BestRun } from "./best-run";
import type { LoadedCity } from "./city-loader";
import { Replay } from "./replay";
import { SlowMotion } from "./slow-motion";

export type BestResult = { seconds: number; isNew: boolean };
export type RushHandlers = { onOver: (score: Readonly<RushScore>) => RushRecord | undefined; onSameCorners: () => void };
export type DerbyHandlers = { onOver: (score: Readonly<DerbyScore>) => DerbyRecord | undefined };
export type RaceSessionOptions = {
  root: HTMLElement;
  request: RaceRequest;
  loaded: LoadedCity;
  settings: SettingsStore;
  sharpness: Sharpness;
  soundCard: SoundCard;
  isDemo: boolean;
  ghost?: GhostRun;
  onFinish: (seconds: number, run?: Ghost) => BestResult | undefined;
  onSaveReplay: (result: ReplayResult, film: Film) => Promise<void>;
  onRestart: () => void;
  onQuit: () => void;
  rush?: RushHandlers;
  derby?: DerbyHandlers;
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
  readonly #trip: Trip;
  readonly #map: BigMap;
  readonly #audio: RaceAudio;
  readonly #controls: Controls;
  readonly #menus: MenuNavigation;
  readonly #muteBadge: MuteBadge;
  readonly #slowMotion = new SlowMotion();
  readonly #rush?: RushRun;
  readonly #derby?: DerbyRun;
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
  #returnsToDriving = false;
  #sinceFinish = 0;
  #hasResults = false;
  #replay?: Replay;
  #isReplaySaved = false;
  #saving?: Promise<void>;

  constructor(options: RaceSessionOptions) {
    this.#options = options;
    this.#audio = new RaceAudio(options.soundCard, signalFor(options.request.setup), options.settings);
    const { root, request, loaded, settings, sharpness, onRestart, onQuit } = options;
    const { route, setup, draft, network } = request;
    const canvas = el("canvas");
    const hudRoot = el("div");
    this.#muteBadge = new MuteBadge(settings);
    root.replaceChildren(canvas, hudRoot, this.#muteBadge.element, el("p", { class: "race-credit", text: text.attribution }));
    const rivalRoutes = route.isOpen && !route.isFree ? planRivalRoutes(network, draft, setup.rivals) : [];
    const course = { city: loaded.city, route, rivalRoutes, closedEdges: draft.closedEdges };
    this.#makeRace = () => new Race({ ...course, setup, playerName: text.playerName });
    this.race = this.#makeRace();
    this.#tape = new RaceTape(options.isDemo, route.isFree && !route.isDerby ? 0 : undefined);
    this.#bestRun = new BestRun(options.ghost, route);
    const guide = new StreetGuide(loaded.city, draft.closedEdges);
    guide.update(this.race.player.vehicle);
    this.#guide = guide;
    const mood = moodFor(readTimeOfDay(setup.timeOfDay));
    const stage = { city: loaded.city, route, scenery: loaded.view, race: this.race, guide, mood };
    this.#renderer = new RaceRenderer(canvas, { ...stage, sharpness, ghostCarId: this.#bestRun.carId });
    this.#rush = request.rush && new RushRun(request.rush, setup.speed);
    this.#derby = route.isDerby ? new DerbyRun() : undefined;
    const restartLabel = route.isFree ? raceText.freeDrive.restart : this.#rush && rushText.results.restart;
    this.#trip = new Trip(loaded.city, route, draft.closedEdges);
    const menu = { onResume: () => this.#setPaused(false), onMap: () => this.#openMap(), onRestart, onQuit, restartLabel };
    const streets = { city: loaded.city, route, closedEdges: draft.closedEdges, trip: this.#trip, settings };
    this.#hud = new RaceHud(hudRoot, { ...streets, guide, run: this.#rush ?? this.#derby, ...menu });
    this.#map = new BigMap({ ...streets, root: hudRoot, race: this.race, onClose: () => this.#closeMap() });
    this.#controls = new Controls(window, (action) => this.#handleAction(action));
    this.#menus = new MenuNavigation(hudRoot);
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
    this.#replay?.dispose();
    this.#map.close();
    for (const part of [this.#muteBadge, this.#controls, this.#menus, this.#audio, this.#hud, this.#renderer]) part.dispose();
    this.#options.root.replaceChildren();
  }

  readonly #frame = (now: number): void => {
    this.#frameRequest = requestAnimationFrame(this.#frame);
    const sinceLastFrame = (now - this.#lastFrameAt) / 1000;
    const dt = Math.min(MAX_FRAME_SECONDS, sinceLastFrame);
    this.#lastFrameAt = now;
    const input = this.#controls.read(dt, this.#options.settings.steering);
    this.#hud.usesGamepad = this.#controls.usesGamepad;
    if (this.#map.isOpen) this.#map.frame(dt);
    else if (!this.#replay && (this.#isPaused || this.#hasResults)) this.#menus.update();
    if (this.#replay) {
      this.#renderer.keepPace(sinceLastFrame);
      this.#replay.frame(dt);
      return;
    }
    if (this.#isPaused) return;

    this.#renderer.keepPace(sinceLastFrame);
    this.race.canWreck = this.#options.settings.wallCrashes;
    this.race.bouncesOffCars = this.#options.settings.carBounces;
    const raceDt = this.#slowMotion.scale(dt);
    const events = this.#followRun(this.#tape.drive(this.race, raceDt, input));
    this.#slowMotion.watch(events);
    this.#rumble(events);
    this.#bestRun.update(this.race, events, this.#options.settings.ghost);
    if (!this.race.player.isWrecked) this.#guide.update(this.race.player.vehicle);
    this.#followTrip(dt);
    this.#renderer.frame(raceDt, events, this.#bestRun.pose);
    this.#hud.update(this.race, events, dt, this.#bestRun);
    this.#audio.followPace(this.#slowMotion.pace);
    this.#audio.update(this.race, events, dt);
    this.#showResultsWhenDone(dt);
  };

  #followRun(events: RaceEvent[]): RaceEvent[] {
    const run = this.#rush ?? this.#derby;
    if (!run) return events;
    const news = run.follow(this.race, events);
    if (run.isOver) this.#tape.stop(this.race);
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
    const { rush, derby, onFinish } = this.#options;
    const onReplay = this.#tape.isCutShort ? undefined : () => this.#watchReplay();
    if (this.#rush && rush) this.#hud.showRushResults(this.#rush, { onSameCorners: rush.onSameCorners, onReplay, record: rush.onOver(this.#rush.score) });
    else if (this.#derby) this.#hud.showDerbyResults(this.#derby, this.race.style, { onReplay, record: derby?.onOver(this.#derby.score) });
    else this.#hud.showResults(this.race, { best: onFinish(player.finishTime, this.#bestRun.record(this.race)), onReplay });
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
      onSave: this.#isReplaySaved ? undefined : (film) => this.#saveReplay(film),
    });
  }

  #saveReplay(film: Film): Promise<void> {
    this.#saving ??= this.#options.onSaveReplay(this.#result, film).then(
      () => void (this.#isReplaySaved = true),
      (error: unknown) => {
        this.#saving = undefined;
        throw error;
      },
    );
    return this.#saving;
  }

  get #result(): ReplayResult {
    if (this.#rush) return { game: "rush", points: this.#rush.score.points, corners: this.#rush.score.corners };
    if (this.#derby) return { game: "derby", cars: this.#derby.score.cars };
    const { player, racers, time } = this.race;
    return { game: "race", seconds: player.finishTime ?? time, place: player.place, racers: racers.length };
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

  #followTrip(dt: number): void {
    const reached = this.#trip.follow(this.race.player, dt);
    if (reached) this.#hud.announce({ ...mapText.arrived, detail: reached.name, tone: "info" });
  }

  #openMap(): void {
    if (this.#hasResults || this.#map.isOpen) return;
    this.#returnsToDriving = !this.#isPaused;
    this.#setPaused(true);
    this.#hud.setHidden(true);
    this.#map.open(this.#controls.usesGamepad ? "gamepad" : "keyboard", this.#returnsToDriving);
  }

  #closeMap(): void {
    this.#map.close();
    this.#hud.setHidden(false);
    if (this.#returnsToDriving) this.#setPaused(false);
    else this.#redraw();
  }

  #redraw(): void {
    this.#renderer.frame(0, [], this.#bestRun.pose);
    this.#hud.update(this.race, [], 0, this.#bestRun);
  }

  #handleAction(action: MenuAction): boolean {
    if (this.#replay && action !== "mute") return false;
    if (this.#map.isOpen && action !== "mute") return this.#closeMapWith(action);
    if (action === "map" && (this.#isPaused || this.#hasResults)) return false;
    const actions: Record<MenuAction, () => void> = {
      pause: () => this.#setPaused(!this.#isPaused),
      camera: () => this.#renderer.cycleCamera(),
      respawn: () => this.#tape.respawn(this.race),
      mute: () => this.#options.settings.toggleSound(),
      map: () => this.#openMap(),
    };
    actions[action]();
    return true;
  }

  #closeMapWith(action: MenuAction): boolean {
    if (action === "map" || action === "pause") this.#closeMap();
    return action === "map";
  }

  #setPaused(isPaused: boolean): void {
    if (this.#hasResults || isPaused === this.#isPaused) return;
    this.#isPaused = isPaused;
    this.#hud.setPaused(isPaused, this.race);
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
