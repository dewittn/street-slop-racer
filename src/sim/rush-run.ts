import tuning from "../../config/rush.json";
import type { RushPlan } from "../course/types";
import type { CornerEvent, RaceEvent, RaceView } from "./types";

export type RushScore = { points: number; corners: number; metres: number; seconds: number };

const { clock, points: pointRules } = tuning;

export class RushRun {
  secondsLeft: number;
  isOver = false;
  readonly #plan: RushPlan;
  readonly #score: RushScore = { points: 0, corners: 0, metres: 0, seconds: 0 };

  constructor(plan: RushPlan) {
    this.#plan = plan;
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
      if (event.type === "gate") return [this.#reachCorner()];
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

  #reachCorner(): CornerEvent {
    const { legs } = this.#plan;
    const { metres } = legs[this.#score.corners];
    this.#score.corners++;
    const number = this.#score.corners;
    const seconds = legs[number]?.seconds ?? 0;
    const points = Math.round((metres * pointRules.perMetre) / pointRules.roundTo) * pointRules.roundTo;
    this.secondsLeft += seconds;
    this.#score.points += points;
    return { type: "corner", number, seconds, points };
  }
}
