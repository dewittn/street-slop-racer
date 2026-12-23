import duels from "../../../config/duels.json";
import text from "../../../config/text/race.json";
import type { Route } from "../../course/types";
import type { CourseAlert, RaceEvent, TakedownEvent } from "../../sim/types";
import { el, fill } from "../dom";
import { CalloutQueue, type Callout } from "./callout-queue";
import { formatTime } from "./format";

const { callouts, alerts } = text;
const PERCENT = 100;
export function calloutFor(event: RaceEvent, route: Route): Callout | undefined {
  const { laps, isOpen, isFree } = route;
  switch (event.type) {
    case "go":
      return { title: callouts.go, tone: "go", seconds: 1 };
    case "lap":
      return lapCallout(event.lap, event.seconds, laps);
    case "crash":
      return event.isPlayer && event.isWreck ? wreckCallout(isFree) : undefined;
    case "takedown":
      return takedownCallout(event);
    case "gate":
      return isOpen ? checkpointCallout(event.index, event.total - 1) : undefined;
    case "course-alert":
      return alertCallout(event.alert, event.nextGate, route);
    case "finish":
      return event.isPlayer ? { title: callouts.finish, tone: "go", seconds: 2.5 } : undefined;
    default:
      return undefined;
  }
}

function wreckCallout(isFree = false): Callout {
  const { wrecked: title, wreckedDetail, wreckedFreeDetail, wreckedSeconds: seconds } = callouts;
  return { title, detail: isFree ? wreckedFreeDetail : wreckedDetail, tone: "warning", seconds, holdSeconds: seconds };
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

function lapCallout(completed: number, seconds: number, laps: number): Callout | undefined {
  const next = completed + 1;
  if (next > laps) return undefined;
  const title = next === laps ? callouts.finalLap : fill(callouts.lap, { n: next });
  return { title, detail: fill(callouts.lapDetail, { time: formatTime(seconds) }), tone: "info", seconds: 2 };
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

  get isHolding(): boolean {
    return this.#queue.isHolding;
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
