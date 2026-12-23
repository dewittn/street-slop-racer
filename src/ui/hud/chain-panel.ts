import text from "../../../config/text/race.json";
import type { ChainEndEvent, RaceEvent, StyleView } from "../../sim/types";
import { el, fill } from "../dom";
import { field } from "./fields";

export type ChainState = "running" | "banked" | "lost";
export type ChainReadout = { state: ChainState; move: string; multiplier: string; worth: string };

const { style } = text;
const PERCENT = 100;

export function formatScore(score: number): string {
  return Math.round(score).toLocaleString("en-US");
}

export function runningChain({ moves, multiplier, points, lastMove }: StyleView): ChainReadout | undefined {
  if (moves === 0 || !lastMove) return undefined;
  const move = fill(style.move, { name: style.moves[lastMove.move], points: formatScore(lastMove.points) });
  return { state: "running", move, multiplier: fill(style.multiplier, { n: multiplier }), worth: formatScore(points * multiplier) };
}

export function endedChain({ isBanked, moves, multiplier, score, boost }: ChainEndEvent): ChainReadout | undefined {
  if (moves < 2) return undefined;
  const move = isBanked ? fill(style.banked, { boost: Math.round(boost * PERCENT) }) : style.lost;
  return { state: isBanked ? "banked" : "lost", move, multiplier: fill(style.multiplier, { n: multiplier }), worth: formatScore(score) };
}

export class ChainPanel {
  readonly #move = field("hud-chain-move");
  readonly #multiplier = field("hud-chain-multiplier");
  readonly #worth = field("hud-chain-worth");
  readonly #bar = el("div", { class: "hud-chain-bar" });
  readonly element = el("div", { class: "hud-chain" }, [
    this.#move.element,
    el("div", { class: "hud-chain-row" }, [this.#multiplier.element, this.#worth.element]),
    this.#bar,
  ]);
  #ended: ChainReadout | undefined;
  #endedFor = 0;

  constructor() {
    this.element.hidden = true;
  }

  update(view: StyleView, events: readonly RaceEvent[], dt: number): void {
    this.#endedFor += dt;
    if (this.#endedFor > style.endedSeconds) this.#ended = undefined;
    for (const event of events) this.#react(event);
    const readout = runningChain(view) ?? this.#ended;
    this.element.hidden = !readout;
    if (!readout) return;
    this.element.dataset.state = readout.state;
    this.#move.set(readout.move);
    this.#multiplier.set(readout.multiplier);
    this.#worth.set(readout.worth);
    this.#bar.style.setProperty("--left", view.timeLeft.toFixed(2));
  }

  #react(event: RaceEvent): void {
    if (event.type !== "style-move" && event.type !== "chain-end") return;
    this.#endedFor = 0;
    this.#ended = event.type === "chain-end" ? endedChain(event) : undefined;
    this.#multiplier.element.animate?.([{ transform: "scale(1.6)" }, { transform: "scale(1)" }], { duration: 200, easing: "ease-out" });
  }
}
