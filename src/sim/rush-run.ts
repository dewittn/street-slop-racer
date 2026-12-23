import tuning from "../../config/rush.json";
import type { RushPlan, SpeedClass } from "../course/types";
import type { CornerEvent, RaceEvent, RaceView } from "./types";

export type RushScore = { points: number; corners: number; metres: number; seconds: number };

const { clock, points: pointRules, flatOut, multiplier: bonus } = tuning;

export class RushRun {
  secondsLeft: number;
  isOver = false;
  multiplier = 1;
  readonly #plan: RushPlan;
  readonly #flatOutSpeed: number;
  readonly #score: RushScore = { points: 0, corners: 0, metres: 0, seconds: 0 };

  constructor(plan: RushPlan, speed: SpeedClass) {
    this.#plan = plan;
    this.#flatOutSpeed = clock.cruise[speed] * flatOut.cruiseShare;
    this.secondsLeft = clock.startSeconds + plan.legs[0].seconds;
  }

  get score(): Readonly<RushScore> {
    return this.#score;
  }

  follow(view: Pick<RaceView, "time" | "player">, events: readonly RaceEvent[]): RaceEvent[] {
    if (this.isOver) return [...events];
    const before = Math.ceil(this.secondsLeft);
    this.#passTime(view);
    const news = events.flatMap((event) => {
      this.#raiseMultiplier(event);
      if (event.type === "chain-end" && event.isBanked) this.#score.points += event.score;
      if (event.type === "gate") return [this.#reachCorner(view.player.vehicle)];
      return event.type === "finish" ? [] : [event];
    });
    this.isOver = this.secondsLeft <= 0 || this.#score.corners === this.#plan.legs.length;
    if (this.isOver) return [...news, { type: "time-up", isCleared: this.secondsLeft > 0 }];
    const secondsLeft = Math.ceil(this.secondsLeft);
    const isTicking = secondsLeft < before && secondsLeft <= clock.lowSeconds;
    return isTicking ? [...news, { type: "clock-low", secondsLeft }] : news;
  }

  #passTime({ time, player }: Pick<RaceView, "time" | "player">): void {
    const elapsed = time - this.#score.seconds;
    this.#score.seconds = time;
    this.#score.metres += Math.hypot(player.vehicle.vx, player.vehicle.vz) * elapsed;
    this.secondsLeft = Math.max(0, this.secondsLeft - elapsed);
  }

  #raiseMultiplier(event: RaceEvent): void {
    if (event.type === "near-miss") this.#setMultiplier(this.multiplier + bonus.nearMiss);
    if (event.type === "drift-end") this.#setMultiplier(this.multiplier + bonus.drift);
    if (event.type === "crash" && event.isPlayer && event.isWreck) this.#setMultiplier(1);
  }

  #setMultiplier(value: number): void {
    this.multiplier = Math.min(bonus.most, Math.round(value * 10) / 10);
  }

  #reachCorner({ vx, vz }: { vx: number; vz: number }): CornerEvent {
    const { legs } = this.#plan;
    const { multiplier } = this;
    const { metres } = legs[this.#score.corners];
    const isFlatOut = Math.hypot(vx, vz) >= this.#flatOutSpeed;
    this.#score.corners++;
    const number = this.#score.corners;
    const seconds = (legs[number]?.seconds ?? 0) + (isFlatOut ? flatOut.seconds : 0);
    const earned = (metres * pointRules.perMetre + (isFlatOut ? flatOut.points : 0)) * multiplier;
    const points = Math.round(earned / pointRules.roundTo) * pointRules.roundTo;
    this.secondsLeft += seconds;
    this.#score.points += points;
    this.multiplier = 1;
    return { type: "corner", number, seconds, points, multiplier, isFlatOut };
  }
}
