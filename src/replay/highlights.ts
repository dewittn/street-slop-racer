import settings from "../../config/replay.json";
import type { RaceEvent } from "../sim/types";
import type { Film } from "./film";
import type { PlayerPath, Span } from "./player-path";

export type HighlightKind = keyof typeof settings.highlights;
export type Highlight = Span & { kind: HighlightKind; at: number; weight: number };

const { highlights: rules } = settings;

export function findHighlights(path: PlayerPath): Highlight[] {
  const { film } = path;
  const found = film.events.flatMap(({ at, event }) => fromEvent(event, at, path));
  return [...found, ...drifts(film)].sort((a, b) => a.from - b.from);
}

function fromEvent(event: RaceEvent, at: number, path: PlayerPath): Highlight[] {
  if (event.type === "go") return [around("start", at)];
  if (event.type === "finish" && event.isPlayer) return [around("finish", at)];
  if (event.type === "traffic-hit" && event.isPlayer && event.severity >= rules.smash.minSeverity) return [around("smash", at)];
  if (event.type === "landing" && event.isPlayer && event.airTime >= rules.jump.minAirSeconds) return [around("jump", at, event.airTime)];
  if (event.type === "takedown" && event.isByPlayer) return [around("takedown", at)];
  if (event.type !== "crash" || !event.isWreck) return [];
  if (event.isPlayer) return [around("wreck", at)];
  const player = path.at(at);
  const isNear = Math.hypot(event.at.x - player.x, event.at.z - player.z) < rules.rivalWreck.withinM;
  return isNear ? [around("rivalWreck", at)] : [];
}

function drifts(film: Film): Highlight[] {
  const found: Highlight[] = [];
  let began: number | undefined;
  for (let frame = 0; frame < film.frames; frame++) {
    const isDrifting = film.playerHas(frame, "isDrifting") && frame < film.frames - 1;
    if (isDrifting) began ??= frame;
    if (isDrifting || began === undefined) continue;
    const seconds = (frame - began) * film.frameSeconds;
    if (seconds >= rules.drift.minSeconds) found.push(around("drift", film.timeOf(frame), Math.min(seconds, rules.drift.mostSeconds)));
    began = undefined;
  }
  return found;
}

function around(kind: HighlightKind, at: number, lasted = 0): Highlight {
  const { before, after, weight } = rules[kind];
  return { kind, at, from: at - lasted - before, to: at + after, weight };
}
