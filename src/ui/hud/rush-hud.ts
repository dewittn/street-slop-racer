import text from "../../../config/text/rush.json";
import type { RaceEvent } from "../../sim/types";
import type { RushView } from "../../sim/timed-run";
import { el, fill } from "../dom";
import type { Callout } from "./callout-queue";
import { ClockPanel, GAIN_FRAMES } from "./clock-panel";
import { field } from "./fields";

const { hud } = text;

export class RushHud {
  readonly #run: RushView;
  readonly #clock = new ClockPanel();
  readonly #points = field("hud-big", "0");
  readonly #corners = field("hud-big", "0");
  readonly #multiplier = field("hud-big rush-multiplier");
  readonly #nextCorner = el("div", {}, [el("div", { class: "hud-label", text: hud.nextCorner }), this.#multiplier.element]);
  #shownMultiplier = 1;
  readonly #tally = el("div", { class: "hud-corner hud-standing" }, [
    el("div", {}, [el("div", { class: "hud-label", text: hud.points }), this.#points.element]),
    el("div", {}, [el("div", { class: "hud-label", text: hud.corners }), this.#corners.element]),
    this.#nextCorner,
  ]);
  readonly elements = [...this.#clock.elements, this.#tally];

  constructor(run: RushView) {
    this.#run = run;
    this.#nextCorner.style.visibility = "hidden";
  }

  update(events: readonly RaceEvent[]): void {
    const { clock, score, multiplier } = this.#run;
    this.#clock.update(clock, events);
    this.#points.set(score.points.toLocaleString());
    this.#corners.set(String(score.corners));
    this.#showMultiplier(multiplier);
  }

  #showMultiplier(multiplier: number): void {
    if (multiplier === this.#shownMultiplier) return;
    const hasGrown = multiplier > this.#shownMultiplier;
    this.#shownMultiplier = multiplier;
    this.#nextCorner.style.visibility = multiplier > 1 ? "visible" : "hidden";
    this.#multiplier.set(formatMultiplier(multiplier));
    if (hasGrown) this.#multiplier.element.animate?.(GAIN_FRAMES, { duration: 420, easing: "ease-out" });
  }
}

function formatMultiplier(multiplier: number): string {
  return fill(hud.multiplier, { multiplier: multiplier.toFixed(1) });
}

export function rushCallout(event: RaceEvent): Callout | undefined {
  if (event.type === "corner") {
    const parts = [
      ...(event.isFlatOut ? [hud.flatOut] : []),
      fill(hud.gainedDetail, { points: event.points.toLocaleString() }),
      ...(event.multiplier > 1 ? [formatMultiplier(event.multiplier)] : []),
    ];
    const detail = parts.join("  ");
    return { title: fill(hud.gained, { seconds: event.seconds }), detail, tone: "time", seconds: hud.gainedSeconds };
  }
  if (event.type !== "time-up") return undefined;
  const { cleared, timeUp, overSeconds } = hud;
  return { title: event.isCleared ? cleared : timeUp, tone: event.isCleared ? "time" : "warning", seconds: overSeconds };
}
