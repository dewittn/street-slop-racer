export type Steps<T> = Generator<void, T, void>;

export function finish<T>(steps: Steps<T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

export function* inSteps<In, Out>(items: readonly In[], size: number, work: (item: In) => Out): Steps<Out[]> {
  const results: Out[] = [];
  for (let start = 0; start < items.length; start += size) {
    for (const item of items.slice(start, start + size)) results.push(work(item));
    yield;
  }
  return results;
}
