import text from "../../../config/text/race.json";
import type { Route } from "../../course/types";
import type { RaceEvent, RaceView } from "../../sim/types";
import type { City } from "../../world/city";
import { el } from "../dom";
import { CalloutBanner, calloutFor } from "./callouts";
import { field } from "./fields";
import { FinishPointer } from "./finish-pointer";
import { Minimap } from "./minimap";
import { pauseMenu, resultsScreen, type Best, type MenuCallbacks } from "./overlays";
import { Hints, SpeedPanel, StandingPanel, TimingPanel } from "./panels";
import { StreetBlade } from "./street-blade";

type Options = { city: City; route: Route } & MenuCallbacks;

export class RaceHud {
  usesGamepad = false;
  readonly #options: Options;
  readonly #element: HTMLElement;
  readonly #speed = new SpeedPanel();
  readonly #standing: StandingPanel;
  readonly #timing = new TimingPanel();
  readonly #blade: StreetBlade;
  readonly #minimap: Minimap;
  readonly #pointer: FinishPointer | undefined;
  readonly #hints = new Hints();
  readonly #banner = new CalloutBanner();
  readonly #count = field("hud-count");
  readonly #wrongWay = field("hud-wrong-way", text.callouts.wrongWay);
  readonly #driftScore = field("hud-drift-score");
  readonly #drift = el("div", { class: "hud-drift" }, [
    el("div", { class: "hud-drift-label", text: text.callouts.drift }),
    this.#driftScore.element,
  ]);
  #overlay: HTMLElement | undefined;
  #hasResults = false;

  constructor(root: HTMLElement, options: Options) {
    this.#options = options;
    this.#standing = new StandingPanel(options.route);
    this.#blade = new StreetBlade(options.city);
    this.#minimap = new Minimap(options.city, options.route);
    this.#count.show(false);
    this.#wrongWay.show(false);
    this.#drift.hidden = true;
    this.#pointer = options.route.isOpen ? new FinishPointer(options.route) : undefined;
    this.#element = el("div", { class: options.route.isOpen ? "hud is-open" : "hud" }, [
      this.#standing.element,
      this.#blade.element,
      this.#timing.element,
      el("div", { class: "hud-corner hud-map" }, [this.#minimap.element]),
      this.#speed.element,
      el("div", { class: "hud-centre" }, [this.#count.element, this.#banner.element, this.#wrongWay.element]),
      this.#drift,
      this.#hints.element,
    ]);
    if (this.#pointer) this.#blade.element.after(this.#pointer.element);
    root.append(this.#element);
  }

  update(view: RaceView, events: readonly RaceEvent[], dt: number): void {
    this.#speed.update(view);
    this.#standing.update(view, this.#options.route);
    this.#timing.update(view, this.#options.route);
    this.#blade.update(view.player.vehicle, dt);
    this.#minimap.draw(view);
    this.#pointer?.update(view, dt);
    this.#hints.update(this.usesGamepad, view.phase === "racing", dt);
    this.#banner.tick(dt);
    this.#updateDrift(view);
    for (const event of events) this.#handle(event);
    this.#count.show(view.phase === "countdown");
    const isWrongWay = !this.#options.route.isOpen && view.player.isGoingWrongWay;
    this.#wrongWay.show(view.phase === "racing" && isWrongWay);
  }

  setPaused(isPaused: boolean): void {
    if (this.#hasResults) return;
    this.#element.classList.toggle("is-paused", isPaused);
    if (!isPaused) this.#closeOverlay();
    else if (!this.#overlay) this.#openOverlay(pauseMenu(this.#options));
  }

  showResults(view: RaceView, best?: Best): void {
    this.#closeOverlay();
    this.#hasResults = true;
    this.#banner.clear();
    this.#element.classList.remove("is-paused");
    this.#element.classList.add("is-finished");
    this.#openOverlay(resultsScreen(view, this.#options, best));
  }

  dispose(): void {
    this.#element.remove();
  }

  #handle(event: RaceEvent): void {
    if (event.type !== "count") {
      const callout = calloutFor(event, this.#options.route);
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

  #updateDrift({ phase, player }: RaceView): void {
    const score = Math.round(player.driftScore);
    const isShown = score > 0 && phase === "racing";
    if (this.#drift.hidden === isShown) this.#drift.hidden = !isShown;
    if (isShown) this.#driftScore.set(String(score));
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
