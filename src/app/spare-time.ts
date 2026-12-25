export type Work = (timeLeft: () => number) => boolean;
export type WhenIdle = (run: (timeLeft: () => number) => void) => () => void;

const SLICE_MS = 8;
const PAUSE_MS = 24;

export class SpareTime {
  readonly #work: Work;
  readonly #whenIdle: WhenIdle;
  #cancel?: () => void;

  constructor(work: Work, whenIdle: WhenIdle = whenBrowserIsIdle) {
    this.#work = work;
    this.#whenIdle = whenIdle;
  }

  wake(): void {
    this.#cancel ??= this.#whenIdle((timeLeft) => {
      this.#cancel = undefined;
      const isDone = this.#work(timeLeft);
      if (!isDone) this.wake();
    });
  }

  rest(): void {
    this.#cancel?.();
    this.#cancel = undefined;
  }
}

function whenBrowserIsIdle(run: (timeLeft: () => number) => void): () => void {
  const slice = () => {
    const endsAt = performance.now() + SLICE_MS;
    run(() => endsAt - performance.now());
  };
  if (!("scheduler" in globalThis)) {
    const timer = setTimeout(slice, PAUSE_MS);
    return () => clearTimeout(timer);
  }
  const stop = new AbortController();
  scheduler.postTask(slice, { priority: "background", signal: stop.signal }).catch((error: unknown) => {
    if (!stop.signal.aborted) reportError(error);
  });
  return () => stop.abort();
}
