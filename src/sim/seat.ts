import derby from "../../config/derby.json";
import rules from "../../config/scoring.json";
import { CleanRun } from "./clean-run";
import type { Driver } from "./driver";
import { Horn, type Signal } from "./horn";
import { LeanWatch } from "./lean-watch";
import { NearMissWatch } from "./near-miss";
import { StyleChain } from "./style-chain";
import type { Call } from "./traffic-manners";
import type { RaceEvent } from "./types";

export class Seat {
  readonly driver: Driver;
  readonly style: StyleChain;
  readonly nearMisses = new NearMissWatch();
  readonly leaning = new LeanWatch();
  readonly #horn: Horn;
  readonly #cleanRun = new CleanRun();
  readonly #rammed = new Set<number>();
  readonly #isDerby: boolean;

  constructor(driver: Driver, signal: Signal, isDerby: boolean) {
    this.driver = driver;
    this.style = new StyleChain(isDerby);
    this.#horn = new Horn(signal);
    this.#isDerby = isDerby;
  }

  get isDone(): boolean {
    return this.driver.finishTime !== undefined;
  }

  get cleanRun(): number {
    return this.#cleanRun.share;
  }

  sound(isPressed: boolean): void {
    this.#horn.press(isPressed && !this.isDone && !this.driver.isWrecked);
    this.driver.vehicle.isSounding = this.#horn.isSounding && !this.isDone;
  }

  call(seats: number): Call | undefined {
    const { isSounding, rules, blasts } = this.#horn;
    return isSounding ? { from: this.driver.vehicle, rules, blast: blasts * seats + this.driver.id } : undefined;
  }

  payForDriving(news: readonly RaceEvent[], dt: number): void {
    const { car, courseAlert, isWrecked } = this.driver;
    this.#cleanRun.hear(news);
    if (this.isDone || isWrecked || this.#isDerby) return;
    car.addBoost(courseAlert ? -this.#cleanRun.forfeit(dt) : this.#cleanRun.earn(car.speed, dt));
  }

  keepStyle(news: readonly RaceEvent[], dt: number): RaceEvent[] {
    const { driftScore, vehicle, car } = this.driver;
    const isBusy = driftScore > rules.minDriftScore || vehicle.airTime > rules.minAirSeconds || vehicle.slipstream > 0;
    const outcome = [...this.style.hear(news), ...this.style.tick(dt, isBusy)];
    for (const event of outcome) if (event.type === "chain-end") car.addBoost(event.boost);
    return outcome;
  }

  ram(carId: number, isPileUp: boolean): RaceEvent | undefined {
    if (!this.#isDerby || this.isDone || this.#rammed.has(carId)) return undefined;
    this.#rammed.add(carId);
    this.driver.car.addBoost(derby.ram.boost);
    return { type: "ram", count: this.#rammed.size, isPileUp };
  }
}
