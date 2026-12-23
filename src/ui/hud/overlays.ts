import text from "../../../config/text/race.json";
import type { Racer, ScoredRaceView } from "../../sim/types";
import { el, fill } from "../dom";
import { formatTime, ordinal } from "./format";
import { styleSummary } from "./style-summary";

export type MenuCallbacks = { onResume: () => void; onMap: () => void; onRestart: () => void; onQuit: () => void; restartLabel?: string };
export type Best = { seconds: number; isNew: boolean };
export type Outcome = { best?: Best; onReplay?: () => void };

const { pause, results } = text;

export function pauseMenu({ onResume, onMap, onRestart, onQuit, restartLabel = pause.restart }: MenuCallbacks, settings: HTMLElement, summary?: HTMLElement | false): HTMLElement {
  return dialog("hud-pause", pause.title, [
    el("h2", { class: "hud-dialog-title", text: pause.title }),
    ...(summary ? [summary] : []),
    el("div", { class: "hud-actions is-stacked" }, [
      button(pause.resume, onResume, { class: "is-primary", "data-menu-back": "" }),
      button(pause.map, onMap),
      button(restartLabel, onRestart),
      button(pause.quit, onQuit),
    ]),
    settings,
  ]);
}

export function standings(racers: readonly Racer[]): Racer[] {
  return [...racers].sort((a, b) => a.place - b.place);
}

export function resultsScreen(view: ScoredRaceView, callbacks: MenuCallbacks, { best, onReplay }: Outcome = {}): HTMLElement {
  const { player, racers } = view;
  const title = racers.length > 1 ? fill(results.placed, { place: ordinal(player.place) }) : results.solo;
  const time = formatTime(player.finishTime ?? view.time);
  const hasLaps = player.lapTimes.length > 1;
  return dialog("hud-results", results.title, [
    el("h2", { class: "hud-dialog-title", text: title }),
    el("div", { class: "hud-result-time" }, [el("span", { text: time }), ...bestBadge(best)]),
    ...(racers.length > 1 ? [placings(racers, hasLaps)] : []),
    ...(hasLaps ? [lapList(player.lapTimes)] : []),
    styleSummary(view.style, racers.length > 1),
    el("div", { class: "hud-actions" }, [
      button(results.restart, callbacks.onRestart, { class: "is-primary" }),
      ...(onReplay ? [button(results.replay, onReplay)] : []),
      button(results.quit, callbacks.onQuit, { "data-menu-back": "" }),
    ]),
  ]);
}

function bestBadge(best: Best | undefined): HTMLElement[] {
  if (!best) return [];
  if (best.isNew) return [el("strong", { class: "hud-new-best", text: results.newBest })];
  return [el("small", { text: fill(results.best, { time: formatTime(best.seconds) }) })];
}

function placings(racers: readonly Racer[], hasLaps: boolean): HTMLElement {
  const head = [results.place, results.driver, results.time, ...(hasLaps ? [results.bestLap] : [])];
  const rows = standings(racers).map((racer) => {
    const lap = racer.lapTimes.length ? formatTime(Math.min(...racer.lapTimes)) : "–";
    const time = racer.finishTime === undefined ? results.racing : formatTime(racer.finishTime);
    const cells = [ordinal(racer.place), racer.name, time, ...(hasLaps ? [lap] : [])];
    const mark = racer.isPlayer ? "is-player" : "";
    return el("tr", { class: mark }, cells.map((value) => el("td", { text: value })));
  });
  return el("table", { class: "hud-table" }, [
    el("thead", {}, [el("tr", {}, head.map((value) => el("th", { text: value })))]),
    el("tbody", {}, rows),
  ]);
}

function lapList(lapTimes: readonly number[]): HTMLElement {
  const fastest = Math.min(...lapTimes);
  const laps = lapTimes.map((seconds, i) =>
    el("li", { class: seconds === fastest ? "is-fastest" : "" }, [
      el("span", { text: fill(text.labels.lapTimes, { n: i + 1 }) }),
      el("b", { text: formatTime(seconds) }),
    ]),
  );
  return el("section", { class: "hud-lap-list" }, [el("h3", { text: results.yourLaps }), el("ol", {}, laps)]);
}

export function button(label: string, onClick: () => void, attributes: Record<string, string> = {}): HTMLButtonElement {
  const { class: modifier = "", ...rest } = attributes;
  return el("button", {
    class: `hud-button ${modifier}`.trim(),
    text: label,
    attributes: { type: "button", ...rest },
    on: { click: onClick },
  });
}

export function dialog(className: string, label: string, children: HTMLElement[]): HTMLElement {
  return el("div", { class: `hud-overlay ${className}`, attributes: { role: "dialog", "aria-label": label } }, [
    el("div", { class: "hud-dialog" }, children),
  ]);
}
