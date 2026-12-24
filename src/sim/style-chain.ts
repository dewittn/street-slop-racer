import rules from "../../config/scoring.json";
import type { RaceEvent, StyleMove, StyleView } from "./types";

const { chain: tuning } = rules;

export class StyleChain implements StyleView {
  score = 0;
  bestChain = 0;
  bestChainScore = 0;
  takedowns = 0;
  moves = 0;
  points = 0;
  lastMove: StyleView["lastMove"];
  #secondsLeft = 0;
  #isOver = false;
  readonly #banksInWrecks: boolean;

  constructor(banksInWrecks = false) {
    this.#banksInWrecks = banksInWrecks;
  }

  get multiplier(): number {
    return Math.min(tuning.mostMultiplier, this.moves);
  }

  get timeLeft(): number {
    return this.#secondsLeft / tuning.windowSeconds;
  }

  hear(events: readonly RaceEvent[]): RaceEvent[] {
    return events.flatMap((event) => {
      if (this.#isOver) return [];
      if (event.type === "takedown" && event.isByPlayer) this.takedowns++;
      if (endsChain(event)) {
        if (event.type === "finish") return this.finish();
        return this.#end(event.type === "crash" && this.#banksInWrecks);
      }
      const move = moveFrom(event);
      return move ? [this.#add(...move)] : [];
    });
  }

  finish(): RaceEvent[] {
    this.#isOver = true;
    return this.#end(true);
  }

  tick(dt: number, isBusy: boolean): RaceEvent[] {
    if (this.moves === 0 || isBusy) return [];
    this.#secondsLeft -= dt;
    return this.#secondsLeft > 0 ? [] : this.#end(true);
  }

  #add(move: StyleMove, points: number): RaceEvent {
    this.moves++;
    this.points += points;
    this.lastMove = { move, points };
    this.#secondsLeft = tuning.windowSeconds;
    return { type: "style-move", move, points, multiplier: this.multiplier };
  }

  #end(isBanked: boolean): RaceEvent[] {
    if (this.moves === 0) return [];
    const { moves, multiplier } = this;
    const score = this.points * multiplier;
    const boost = isBanked ? Math.min(tuning.mostBoost, tuning.boostPerExtraMove * (moves - 1)) : 0;
    if (isBanked) this.#bank(score);
    this.moves = 0;
    this.points = 0;
    this.lastMove = undefined;
    return [{ type: "chain-end", isBanked, moves, multiplier, score, boost }];
  }

  #bank(score: number): void {
    this.score += score;
    this.bestChain = Math.max(this.bestChain, this.multiplier);
    this.bestChainScore = Math.max(this.bestChainScore, score);
  }
}

function endsChain(event: RaceEvent): boolean {
  if (event.type === "crash") return event.isPlayer && event.isWreck;
  return (event.type === "respawn" || event.type === "finish") && event.isPlayer;
}

function moveFrom(event: RaceEvent): [StyleMove, number] | undefined {
  const { nearMiss, slingshot, takedown, ram, pileUp, airPerSecond } = tuning.points;
  switch (event.type) {
    case "drift-end":
      return ["drift", event.score];
    case "near-miss":
      return ["nearMiss", nearMiss * event.count];
    case "slingshot":
      return event.isPlayer ? ["slingshot", slingshot] : undefined;
    case "takedown":
      return event.isByPlayer ? ["takedown", takedown] : undefined;
    case "ram":
      return event.isPileUp ? ["pileUp", pileUp] : ["ram", ram];
    case "landing":
      if (!event.isPlayer || event.airTime < tuning.minAirSeconds) return undefined;
      return [event.airTime >= tuning.bigAirSeconds ? "bigAir" : "air", Math.round(event.airTime * airPerSecond)];
    default:
      return undefined;
  }
}
