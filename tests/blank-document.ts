export function useBlankDocument(): void {
  const pen: object = new Proxy(() => undefined, { get: () => pen, apply: () => pen, set: () => true });
  const measured = { width: 10, actualBoundingBoxAscent: 10 };
  const context = new Proxy({}, { get: (_, key) => (key === "measureText" ? () => measured : pen), set: () => true });
  const createElement = () => ({ width: 0, height: 0, getContext: () => context });
  Object.assign(globalThis, { document: { createElement, fonts: { load: () => Promise.resolve([]) } } });
}
