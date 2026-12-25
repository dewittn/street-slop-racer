import type { WhenIdle } from "../../src/app/spare-time";

export class Idle {
  readonly #waiting = new Set<() => void>();
  readonly #sliceMs: number;

  constructor(sliceMs = 0) {
    this.#sliceMs = sliceMs;
  }

  readonly when: WhenIdle = (run) => {
    const task = () => run(() => this.#sliceMs);
    this.#waiting.add(task);
    return () => this.#waiting.delete(task);
  };

  pass(): number {
    const tasks = [...this.#waiting];
    this.#waiting.clear();
    for (const task of tasks) task();
    return tasks.length;
  }

  passAll(): number {
    let passes = 0;
    while (this.pass() > 0) passes++;
    return passes;
  }
}
