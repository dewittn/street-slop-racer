import text from "../../config/text/app.json";
import mapText from "../../config/text/big-map.json";
import { RaceAudio } from "../audio/race-audio";
import type { SoundCard } from "../audio/sound-card";
import { readTimeOfDay } from "../course/time-of-day";
import type { RaceSetup, Route } from "../course/types";
import type { GhostPose } from "../ghost/ghost-run";
import { Controls, type MenuAction } from "../input/controls";
import { MenuNavigation } from "../input/menu-navigation";
import { Trip } from "../navigation/trip";
import { moodFor } from "../render/mood";
import type { Sharpness } from "../render/race/picture/sharpness";
import { LOOK_AHEAD } from "../render/race/look-around";
import { RaceRenderer } from "../render/race/race-renderer";
import type { SettingsStore } from "../settings/settings-store";
import { signalFor } from "../sim/horn";
import { StreetGuide } from "../sim/street-guide";
import type { RunView } from "../sim/timed-run";
import type { DriveInput, RaceEvent, ScoredRaceView } from "../sim/types";
import { BigMap } from "../ui/big-map/big-map";
import { el } from "../ui/dom";
import type { MenuCallbacks } from "../ui/hud/overlays";
import { RaceHud, type Rivalry } from "../ui/hud/race-hud";
import { MuteBadge } from "../ui/mute-badge";
import type { LoadedCity } from "./city-loader";

export type Venue = { root: HTMLElement; loaded: LoadedCity; settings: SettingsStore; sharpness: Sharpness; soundCard: SoundCard };
export type CockpitOptions = Venue & {
  route: Route;
  closedEdges: ReadonlySet<number>;
  setup: RaceSetup;
  race: ScoredRaceView;
  menu: Omit<MenuCallbacks, "onResume" | "onMap">;
  onRespawn: () => void;
  onHide?: () => void;
  ghostCarId?: string;
  run?: RunView;
  isLive?: boolean;
  tagged?: readonly number[];
};
type Moment = { dt: number; raceDt?: number; rivalry?: Rivalry & { pose?: GhostPose } };

const MAX_FRAME_SECONDS = 0.1;
const CRASH_RUMBLE_MS = 260;
const ALERT_RUMBLE = { strength: 0.5, milliseconds: 180 };
const TAKEDOWN_RUMBLE = { strength: 0.8, milliseconds: 320 };

export class Cockpit {
  isAway = false;
  hasResults = false;
  readonly renderer: RaceRenderer;
  readonly audio: RaceAudio;
  readonly hud: RaceHud;
  readonly guide: StreetGuide;
  readonly #options: CockpitOptions;
  readonly #trip: Trip;
  readonly #map: BigMap;
  readonly #controls: Controls;
  readonly #menus: MenuNavigation;
  readonly #muteBadge: MuteBadge;
  readonly #onResize = () => this.renderer.resize();
  readonly #onVisibility = () => {
    if (!document.hidden) return;
    if (!this.#options.isLive) this.setPaused(true);
    this.#options.onHide?.();
  };
  #rivalry: Moment["rivalry"];
  #frameRequest = 0;
  #lastFrameAt = 0;
  #isPaused = false;
  #returnsToDriving = false;

  constructor(options: CockpitOptions) {
    this.#options = options;
    const { root, loaded, settings, sharpness, soundCard, route, closedEdges, setup, race, menu, ghostCarId, run, isLive, tagged } = options;
    this.audio = new RaceAudio(soundCard, signalFor(setup), settings);
    const canvas = el("canvas");
    const hudRoot = el("div");
    this.#muteBadge = new MuteBadge(settings);
    root.replaceChildren(canvas, hudRoot, this.#muteBadge.element, el("p", { class: "race-credit", text: text.attribution }));
    this.guide = new StreetGuide(loaded.city, closedEdges);
    this.guide.update(race.player.vehicle);
    const mood = moodFor(readTimeOfDay(setup.timeOfDay));
    const stage = { city: loaded.city, route, scenery: loaded.view, race, guide: this.guide, mood };
    this.renderer = new RaceRenderer(canvas, { ...stage, sharpness, ghostCarId, isLive, tagged });
    this.#trip = new Trip(loaded.city, route, closedEdges);
    const streets = { city: loaded.city, route, closedEdges, trip: this.#trip, settings };
    const callbacks = { ...menu, onResume: () => this.setPaused(false), onMap: () => this.#openMap() };
    this.hud = new RaceHud(hudRoot, { ...streets, guide: this.guide, run, isLive, ...callbacks });
    this.#map = new BigMap({ ...streets, root: hudRoot, race, isLive, onClose: () => this.#closeMap() });
    this.#controls = new Controls(window, (action) => this.#handleAction(action));
    this.#menus = new MenuNavigation(hudRoot);
    window.addEventListener("resize", this.#onResize);
    document.addEventListener("visibilitychange", this.#onVisibility);
  }

  get isPaused(): boolean {
    return this.#isPaused;
  }

  start(onFrame: (dt: number, sinceLastFrame: number) => void): void {
    this.audio.resume();
    this.#lastFrameAt = performance.now();
    const frame = (now: number): void => {
      this.#frameRequest = requestAnimationFrame(frame);
      const sinceLastFrame = (now - this.#lastFrameAt) / 1000;
      this.#lastFrameAt = now;
      onFrame(Math.min(MAX_FRAME_SECONDS, sinceLastFrame), sinceLastFrame);
    };
    this.#frameRequest = requestAnimationFrame(frame);
  }

  dispose(): void {
    cancelAnimationFrame(this.#frameRequest);
    window.removeEventListener("resize", this.#onResize);
    document.removeEventListener("visibilitychange", this.#onVisibility);
    this.#map.close();
    for (const part of [this.#muteBadge, this.#controls, this.#menus, this.audio, this.hud, this.renderer]) part.dispose();
    this.#options.root.replaceChildren();
  }

  read(dt: number): DriveInput {
    const input = this.#controls.read(dt, this.#options.settings.steering);
    this.hud.usesGamepad = this.#controls.usesGamepad;
    if (this.#map.isOpen) this.#map.frame(dt);
    else if (!this.isAway && (this.#isPaused || this.hasResults)) this.#menus.update();
    return input;
  }

  draw(events: readonly RaceEvent[], { dt, raceDt = dt, rivalry }: Moment): void {
    const { race, route } = this.#options;
    this.#rivalry = rivalry;
    this.#rumble(events);
    this.guide.wanted = route.gates.at(race.player.nextGate)?.corner?.streets ?? [];
    if (!race.player.isWrecked) this.guide.update(race.player.vehicle);
    this.#followTrip(dt);
    this.renderer.lookAround(this.#isPaused || this.hasResults ? LOOK_AHEAD : this.#controls.look);
    this.renderer.frame(raceDt, events, rivalry?.pose);
    this.hud.update(race, events, dt, rivalry);
    this.audio.update(race, events, dt);
  }

  setPaused(isPaused: boolean): void {
    if (this.hasResults || isPaused === this.#isPaused) return;
    this.#isPaused = isPaused;
    this.hud.setPaused(isPaused, this.#options.race);
    if (!this.#options.isLive) this.audio.setPaused(isPaused);
  }

  closeMenus(): void {
    if (this.#map.isOpen) this.#closeMap();
    this.setPaused(false);
  }

  #followTrip(dt: number): void {
    const reached = this.#trip.follow(this.#options.race.player, dt);
    if (reached) this.hud.announce({ ...mapText.arrived, detail: reached.name, tone: "info" });
  }

  #openMap(): void {
    if (this.hasResults || this.#map.isOpen) return;
    this.#returnsToDriving = !this.#isPaused;
    this.setPaused(true);
    this.hud.setHidden(true);
    this.#map.open(this.#controls.usesGamepad ? "gamepad" : "keyboard", this.#returnsToDriving);
  }

  #closeMap(): void {
    this.#map.close();
    this.hud.setHidden(false);
    if (this.#returnsToDriving) this.setPaused(false);
    else this.#redraw();
  }

  #redraw(): void {
    this.renderer.frame(0, [], this.#rivalry?.pose);
    this.hud.update(this.#options.race, [], 0, this.#rivalry);
  }

  #handleAction(action: MenuAction): boolean {
    if (this.isAway && action !== "mute") return false;
    if (this.#map.isOpen && action !== "mute") return this.#closeMapWith(action);
    if (action === "map" && (this.#isPaused || this.hasResults)) return false;
    const actions: Record<MenuAction, () => void> = {
      pause: () => this.setPaused(!this.#isPaused),
      camera: () => this.renderer.cycleCamera(),
      respawn: this.#options.onRespawn,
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
