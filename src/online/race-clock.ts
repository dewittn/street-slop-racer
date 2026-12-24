import settings from "../../config/online.json";
import physics from "../../config/physics.json";

const { startAhead, wantedSpare, gain, slowest, fastest, jumpAt, settleSteps, watchUpdates } = settings.clock;

export class RaceClock {
  step = 0;
  isRunning = false;
  #part = 0;
  #spares: number[] = [];
  #trustsFrom = 0;
  #hasMoved = false;

  sync(serverStep: number, spare?: number): void {
    if (serverStep === 0) return;
    if (!this.isRunning) this.step = serverStep + startAhead;
    this.isRunning = true;
    if (spare === undefined || serverStep < this.#trustsFrom) return;
    this.#spares.push(spare);
    if (this.#spares.length > watchUpdates) this.#spares.shift();
    if (this.#hasMoved && Math.abs(spare - wantedSpare) > jumpAt) this.#jump(serverStep, wantedSpare - spare);
  }

  advance(dt: number): number {
    if (!this.isRunning) return 0;
    this.#part += (dt / physics.stepSeconds) * this.pace;
    const steps = Math.floor(this.#part);
    this.#part -= steps;
    this.step += steps;
    this.#hasMoved ||= steps > 0;
    return steps;
  }

  get pace(): number {
    if (this.#spares.length === 0) return 1;
    const missing = wantedSpare - Math.min(...this.#spares);
    return Math.min(fastest, Math.max(slowest, 1 + missing * gain));
  }

  #jump(serverStep: number, steps: number): void {
    this.step += steps;
    this.#spares = [];
    this.#hasMoved = false;
    this.#trustsFrom = serverStep + settleSteps;
  }
}
