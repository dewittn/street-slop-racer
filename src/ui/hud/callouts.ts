import duels from "../../../config/duels.json";
import rules from "../../../config/scoring.json";
import text from "../../../config/text/race.json";
import type { Route } from "../../course/types";
import type { CourseAlert, RaceEvent, TakedownEvent } from "../../sim/types";
import { el, fill } from "../dom";
import { CalloutQueue, type Callout } from "./callout-queue";
import { formatTime } from "./format";

const { callouts, alerts } = text;
const PERCENT = 100;
const wreckCallout: Callout = {
  title: callouts.wrecked,
  detail: callouts.wreckedDetail,
  tone: "warning",
  seconds: callouts.wreckedSeconds,
  holdSeconds: callouts.wreckedSeconds,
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
    case "takedown":
      return takedownCallout(event);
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

function takedownCallout({ by, victim, isByPlayer, isOfPlayer }: TakedownEvent): Callout | undefined {
  const { title, detail, sufferedTitle, sufferedDetail, seconds, holdSeconds } = text.takedowns;
  const boost = Math.round(duels.takedown.boost * PERCENT);
  if (isByPlayer) return { title, detail: fill(detail, { name: victim, boost }), tone: "takedown", seconds, holdSeconds };
  if (!isOfPlayer) return undefined;
  return { title: sufferedTitle, detail: fill(sufferedDetail, { name: by }), tone: "warning", seconds, holdSeconds };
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
  readonly #queue = new CalloutQueue();
  readonly element = el("div", { class: "hud-callout", attributes: { "aria-live": "polite" } }, [this.#title, this.#detail]);
  #shown: Callout | undefined;

  constructor() {
    this.element.hidden = true;
  }

  show(callout: Callout): void {
    this.#queue.offer(callout);
    this.#sync();
  }

  tick(dt: number): void {
    this.#queue.tick(dt);
    this.#sync();
  }

  clear(): void {
    this.#queue.clear();
    this.#sync();
  }

  #sync(): void {
    const { current } = this.#queue;
    if (current === this.#shown) return;
    this.#shown = current;
    this.element.hidden = !current;
    if (!current) return;
    this.#title.textContent = current.title;
    this.#detail.textContent = current.detail ?? "";
    this.element.dataset.tone = current.tone;
    this.element.animate?.(
      [
        { transform: "scale(1.5) skewX(-8deg)", opacity: 0 },
        { transform: "scale(1) skewX(-8deg)", opacity: 1 },
      ],
      { duration: 180, easing: "ease-out" },
    );
  }
}
