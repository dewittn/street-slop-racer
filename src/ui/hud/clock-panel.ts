import tuning from "../../../config/rush.json";
import text from "../../../config/text/rush.json";
import type { ClockView } from "../../sim/timed-run";
import type { RaceEvent } from "../../sim/types";
import { el } from "../dom";
import { field } from "./fields";

const { look } = tuning;
const ALARM_FRAMES = [{ opacity: 1 }, { opacity: 0 }];
export const GAIN_FRAMES = [
  { transform: "scale(1.28)", color: "#3ee6a8" },
  { transform: "scale(1)" },
];

export class ClockPanel {
  readonly #seconds = field("rush-clock-value");
  readonly #clock = el("div", { class: "hud-corner rush-clock" }, [el("div", { class: "hud-label", text: text.hud.time }), this.#seconds.element]);
  readonly #alarm = el("div", { class: "rush-alarm" });
  readonly elements = [this.#alarm, this.#clock];

  update({ secondsLeft, isLow }: ClockView, events: readonly RaceEvent[]): void {
    this.#seconds.set(formatClock(secondsLeft));
    this.#clock.classList.toggle("is-low", isLow);
    for (const event of events) {
      if (event.type === "corner") this.#seconds.element.animate?.(GAIN_FRAMES, { duration: 520, easing: "ease-out" });
      if (event.type === "clock-low" && event.secondsLeft <= look.alarmFrom) this.#alarm.animate?.(ALARM_FRAMES, { duration: 850, easing: "ease-out" });
    }
  }
}

export function formatClock(seconds: number): string {
  if (seconds < look.tenthsBelow) return (Math.floor(seconds * 10) / 10).toFixed(1);
  const whole = Math.ceil(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
