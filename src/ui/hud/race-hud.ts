import rules from "../../../config/scoring.json";
import text from "../../../config/text/race.json";
import type { Route } from "../../course/types";
import type { DerbyRecord } from "../../course/derby-scores";
import type { RushRecord } from "../../course/rush-scores";
import type { DerbyRun } from "../../sim/derby-run";
import type { RushRun } from "../../sim/rush-run";
import type { RunView } from "../../sim/timed-run";
import type { Point } from "../../geo/projection";
import type { Trip } from "../../navigation/trip";
import type { RaceEvent, RaceView, ScoredRaceView, StyleView } from "../../sim/types";
import type { SettingsStore } from "../../settings/settings-store";
import type { StreetGuide } from "../../sim/street-guide";
import type { City } from "../../world/city";
import { el, fill } from "../dom";
import { SettingsPanel, type SwitchName } from "../settings-panel";
import type { Callout } from "./callout-queue";
import { CalloutBanner, calloutFor } from "./callouts";
import { ChainPanel } from "./chain-panel";
import { field } from "./fields";
import { CoursePointer, headingFor } from "./course-pointer";
import { DerbyHud } from "./derby-hud";
import { derbyResults } from "./derby-results";
import { LeanCue } from "./lean-cue";
import { GapReadout } from "./gap-readout";
import { Minimap } from "./minimap";
import { pauseMenu, resultsScreen, type MenuCallbacks, type Outcome } from "./overlays";
import { Hints, SpeedPanel, StandingPanel, TimingPanel } from "./panels";
import { RushHud, rushCallout } from "./rush-hud";
import { rushResults } from "./rush-results";
import { ScoreBoard } from "./score-board";
import { styleSummary } from "./style-summary";
import { StreetBlade } from "./street-blade";
import { draftReadout, StuntReadout } from "./stunt-readout";

export type Rivalry = { pose?: Point; gap?: number };
type Options = {
  city: City;
  route: Route;
  closedEdges: ReadonlySet<number>;
  guide: StreetGuide;
  trip: Trip;
  settings: SettingsStore;
  run?: RunView;
  isLive?: boolean;
} & MenuCallbacks;
type DerbyEnding = { onReplay?: () => void; record?: DerbyRecord };
type RushEnding = { onSameCorners: () => void; onReplay?: () => void; record?: RushRecord };

const HOST_DECIDES: readonly SwitchName[] = ["wallCrashes", "carBounces", "ghost"];

export class RaceHud {
  usesGamepad = false;
  readonly #options: Options;
  readonly #element: HTMLElement;
  readonly #speed = new SpeedPanel();
  readonly #standing: StandingPanel;
  readonly #timing = new TimingPanel();
  readonly #run?: RushHud | DerbyHud;
  readonly #scores = new ScoreBoard();
  readonly #blade = new StreetBlade();
  readonly #minimap: Minimap;
  readonly #pointer = new CoursePointer();
  readonly #settingsPanel: SettingsPanel;
  readonly #hints = new Hints();
  readonly #gap = new GapReadout();
  readonly #banner = new CalloutBanner();
  readonly #count = field("hud-count");
  readonly #wrongWay = field("hud-wrong-way", text.callouts.wrongWay);
  readonly #drift = new StuntReadout(text.callouts.drift);
  readonly #air = new StuntReadout(text.callouts.flying);
  readonly #draft = new StuntReadout(text.slipstream.label);
  readonly #chain = new ChainPanel();
  readonly #lean = new LeanCue();
  #overlay: HTMLElement | undefined;
  #hasResults = false;

  constructor(root: HTMLElement, options: Options) {
    this.#options = options;
    this.#standing = new StandingPanel(options.route);
    this.#minimap = new Minimap(options.city, options.route, options.closedEdges, options.guide, options.trip);
    if (options.run) this.#run = options.run.game === "rush" ? new RushHud(options.run) : new DerbyHud(options.run);
    this.#count.show(false);
    this.#wrongWay.show(false);
    this.#settingsPanel = new SettingsPanel(options.settings, options.isLive ? HOST_DECIDES : []);
    this.#element = el("div", { class: "hud" }, [
      ...(this.#run?.elements ?? (options.route.isFree ? [] : [this.#standing.element, this.#timing.element])),
      ...(options.run && options.isLive ? [this.#scores.element] : []),
      this.#blade.element,
      this.#pointer.element,
      this.#minimap.element,
      this.#speed.element,
      el("div", { class: "hud-centre" }, [this.#gap.flash, this.#count.element, this.#banner.element, this.#wrongWay.element]),
      this.#drift.element,
      this.#air.element,
      this.#draft.element,
      this.#chain.element,
      this.#lean.element,
      this.#hints.element,
    ]);
    this.#timing.element.append(this.#gap.kept);
    root.append(this.#element);
  }

  update(view: ScoredRaceView, events: readonly RaceEvent[], dt: number, { pose, gap }: Rivalry = {}): void {
    this.#speed.update(view, this.#options.settings.units);
    this.#standing.update(view, this.#options.route);
    this.#timing.update(view, this.#options.route);
    this.#blade.update(this.#options.guide.street, dt);
    this.#minimap.draw(view, dt, pose);
    this.#updatePointer(view, dt);
    this.#hints.update(view, this.usesGamepad, dt);
    this.#banner.tick(dt);
    this.#gap.tick(dt);
    if (gap !== undefined) this.#gap.show(gap);
    this.#updateStunts(view);
    this.#run?.update(events);
    this.#scores.update(view.racers);
    this.#chain.update(view.style, events, dt);
    this.#lean.update(view, events, dt);
    for (const event of events) this.#handle(event);
    this.#count.show(view.phase === "countdown");
    const { isGoingWrongWay, courseAlert } = view.player;
    this.#wrongWay.show(view.phase === "racing" && isGoingWrongWay && !courseAlert);
  }

  announce(callout: Callout): void {
    this.#banner.show(callout);
  }

  setPaused(isPaused: boolean, { style }: Pick<ScoredRaceView, "style">): void {
    if (this.#hasResults) return;
    this.#element.classList.toggle("is-paused", isPaused);
    if (!isPaused) this.#closeOverlay();
    else if (!this.#overlay) this.#openOverlay(pauseMenu(this.#options, this.#settingsPanel.element, this.#options.route.isFree && style.score > 0 && styleSummary(style, false)));
  }

  showResults(view: ScoredRaceView, outcome?: Outcome): void {
    this.showEnding(resultsScreen(view, this.#options, outcome));
  }

  showRushResults({ score, secondsLeft }: RushRun, { record, ...actions }: RushEnding): void {
    const { settings, onRestart, onQuit } = this.#options;
    this.showEnding(rushResults({ score, isCleared: secondsLeft > 0, record, units: settings.units }, { onRestart, onQuit, ...actions }));
  }

  showDerbyResults({ score }: DerbyRun, style: StyleView, { record, onReplay }: DerbyEnding): void {
    const { settings, onRestart, onQuit } = this.#options;
    this.showEnding(derbyResults({ score, style, record, units: settings.units }, { onRestart, onReplay, onQuit }));
  }

  setHidden(isHidden: boolean): void {
    this.#element.hidden = isHidden;
    if (!isHidden) this.#overlay?.querySelector("button")?.focus();
  }

  dispose(): void {
    this.#settingsPanel.dispose();
    this.#element.remove();
  }

  showEnding(results: HTMLElement): void {
    this.#closeOverlay();
    this.#hasResults = true;
    this.#banner.clear();
    this.#element.classList.remove("is-paused");
    this.#element.classList.add("is-finished");
    this.#openOverlay(results);
  }

  #handle(event: RaceEvent): void {
    if (event.type === "gate" || event.type === "corner") this.#speed.celebrate();
    if (event.type !== "count") {
      const callout = rushCallout(event) ?? calloutFor(event, this.#options.route);
      if (callout) this.#banner.show(callout);
      return;
    }
    this.#count.set(String(event.secondsLeft));
    this.#count.element.animate?.(
      [
        { transform: "scale(1.7)", opacity: 0 },
        { transform: "scale(1)", opacity: 1 },
      ],
      200,
    );
  }

  #updatePointer({ player }: RaceView, dt: number): void {
    const heading = headingFor(this.#options.route, player);
    this.#element.classList.toggle("has-pointer", heading !== undefined);
    this.#pointer.show(heading, player, { units: this.#options.settings.units, usesGamepad: this.usesGamepad }, dt);
  }

  #updateStunts({ phase, player }: RaceView): void {
    const isRacing = phase === "racing" && !player.isWrecked;
    const { airTime } = player.vehicle;
    const isFlying = isRacing && airTime >= rules.minAirSeconds;
    const score = Math.round(player.driftScore);
    this.#air.show(isFlying ? fill(text.callouts.flyingSeconds, { seconds: airTime.toFixed(1) }) : undefined);
    const isSliding = isRacing && !isFlying && score > 0;
    this.#drift.show(isSliding ? String(score) : undefined);
    const hasRoom = isRacing && !isFlying && !isSliding && !this.#banner.isHolding;
    this.#draft.show(hasRoom ? draftReadout(player.vehicle.slipstream) : undefined);
  }

  #openOverlay(overlay: HTMLElement): void {
    this.#overlay = overlay;
    this.#element.append(overlay);
    overlay.querySelector("button")?.focus();
  }

  #closeOverlay(): void {
    this.#overlay?.remove();
    this.#overlay = undefined;
  }
}
