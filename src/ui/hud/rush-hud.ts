import tuning from "../../../config/rush.json";
import text from "../../../config/text/rush.json";
import type { RaceEvent } from "../../sim/types";
import type { RushRun } from "../../sim/rush-run";
import { el, fill } from "../dom";
import type { Callout } from "./callout-queue";
import { field } from "./fields";

const { look, clock } = tuning;
const { hud } = text;
const GAIN_FRAMES = [
  { transform: "scale(1.28)", color: "#3ee6a8" },
  { transform: "scale(1)" },
];
const ALARM_FRAMES = [{ opacity: 1 }, { opacity: 0 }];

export class RushHud {
  readonly #run: RushRun;
  readonly #seconds = field("rush-clock-value");
  readonly #clock = el("div", { class: "hud-corner rush-clock" }, [el("div", { class: "hud-label", text: hud.time }), this.#seconds.element]);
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
  readonly #alarm = el("div", { class: "rush-alarm" });
  readonly elements = [this.#alarm, this.#tally, this.#clock];

  constructor(run: RushRun) {
    this.#run = run;
    this.#nextCorner.style.visibility = "hidden";
  }

  update(events: readonly RaceEvent[]): void {
    const { secondsLeft, score, multiplier } = this.#run;
    this.#seconds.set(formatClock(secondsLeft));
    this.#points.set(score.points.toLocaleString());
    this.#corners.set(String(score.corners));
    this.#showMultiplier(multiplier);
    this.#clock.classList.toggle("is-low", secondsLeft <= clock.lowSeconds);
    for (const event of events) {
      if (event.type === "corner") this.#seconds.element.animate?.(GAIN_FRAMES, { duration: 520, easing: "ease-out" });
      if (event.type === "clock-low" && event.secondsLeft <= look.alarmFrom) this.#alarm.animate?.(ALARM_FRAMES, { duration: 850, easing: "ease-out" });
    }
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

export function formatClock(seconds: number): string {
  if (seconds < look.tenthsBelow) return (Math.floor(seconds * 10) / 10).toFixed(1);
  const whole = Math.ceil(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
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
