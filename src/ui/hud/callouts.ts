import rules from "../../../config/scoring.json";
import text from "../../../config/text/race.json";
import type { Route } from "../../course/types";
import type { CourseAlert, RaceEvent } from "../../sim/types";
import { el, fill } from "../dom";
import { formatTime } from "./format";

export type CalloutTone = "go" | "bonus" | "info" | "warning" | "time";
export type Callout = { title: string; detail?: string; tone: CalloutTone; seconds: number };

const { callouts, alerts } = text;
const PERCENT = 100;
const wreckCallout: Callout = {
  title: callouts.wrecked,
  detail: callouts.wreckedDetail,
  tone: "warning",
  seconds: callouts.wreckedSeconds,
};

export function calloutFor(event: RaceEvent, route: Route): Callout | undefined {
  const { laps, isOpen } = route;
  switch (event.type) {
    case "go":
      return { title: callouts.go, tone: "go", seconds: 1 };
    case "near-miss":
      return { title: nearMissTitle(event.count), tone: "bonus", seconds: 1.1 };
    case "lap":
      return lapCallout(event.lap, event.seconds, laps);
    case "landing":
      return event.isPlayer ? airCallout(event.airTime) : undefined;
    case "crash":
      return event.isPlayer && event.isWreck ? wreckCallout : undefined;
    case "gate":
      return isOpen ? checkpointCallout(event.index, event.total - 1) : undefined;
    case "course-alert":
      return alertCallout(event.alert, event.nextGate, route);
    case "drift-end":
      if (event.score < 1) return undefined;
      return { title: callouts.driftBanked, detail: `+${Math.round(event.score)}`, tone: "bonus", seconds: 1.3 };
    case "finish":
      return event.isPlayer ? { title: callouts.finish, tone: "go", seconds: 2.5 } : undefined;
    default:
      return undefined;
  }
}

function checkpointCallout(number: number, total: number): Callout | undefined {
  if (number > total) return undefined;
  const template = number === total ? text.open.lastCheckpointDetail : text.open.checkpointDetail;
  return { title: text.open.checkpointCallout, detail: fill(template, { number, total }), tone: "info", seconds: 1.6 };
}

function alertCallout(alert: CourseAlert, nextGate: number, { gates, isOpen }: Route): Callout {
  const { seconds, missedCheckpoint, missedFinish, missedDetail, missedOpenDetail, offCourse, offCourseDetail } = alerts;
  if (alert === "off-course") return { title: offCourse, detail: offCourseDetail, tone: "warning", seconds };
  const title = gates[nextGate].kind === "finish" ? missedFinish : missedCheckpoint;
  const detail = isOpen ? fill(missedOpenDetail, { number: nextGate }) : missedDetail;
  return { title, detail, tone: "warning", seconds };
}

function nearMissTitle(count: number): string {
  return count > 1 ? fill(callouts.nearMissChain, { count }) : callouts.nearMiss;
}

function lapCallout(completed: number, seconds: number, laps: number): Callout | undefined {
  const next = completed + 1;
  if (next > laps) return undefined;
  const title = next === laps ? callouts.finalLap : fill(callouts.lap, { n: next });
  return { title, detail: fill(callouts.lapDetail, { time: formatTime(seconds) }), tone: "info", seconds: 2 };
}

function airCallout(airTime: number): Callout | undefined {
  if (airTime < callouts.minAirSeconds) return undefined;
  const title = airTime >= callouts.bigAirSeconds ? callouts.bigAir : callouts.air;
  const boost = Math.round(airTime * rules.boostPerAirSecond * PERCENT);
  return { title, detail: fill(callouts.airDetail, { seconds: airTime.toFixed(1), boost }), tone: "bonus", seconds: 1.4 };
}

export class CalloutBanner {
  readonly #title = el("div", { class: "hud-callout-title" });
  readonly #detail = el("div", { class: "hud-callout-detail" });
  readonly element = el("div", { class: "hud-callout", attributes: { "aria-live": "polite" } }, [
    this.#title,
    this.#detail,
  ]);
  #remaining = 0;

  constructor() {
    this.element.hidden = true;
  }

  show({ title, detail = "", tone, seconds }: Callout): void {
    this.#remaining = seconds;
    this.#title.textContent = title;
    this.#detail.textContent = detail;
    this.element.dataset.tone = tone;
    this.element.hidden = false;
    this.element.animate?.(
      [
        { transform: "scale(1.5) skewX(-8deg)", opacity: 0 },
        { transform: "scale(1) skewX(-8deg)", opacity: 1 },
      ],
      { duration: 180, easing: "ease-out" },
    );
  }

  tick(dt: number): void {
    if (this.#remaining <= 0) return;
    this.#remaining -= dt;
    if (this.#remaining <= 0) this.element.hidden = true;
  }

  clear(): void {
    this.#remaining = 0;
    this.element.hidden = true;
  }
}
