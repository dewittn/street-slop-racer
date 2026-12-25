export function useBlankDocument(): void {
  const pen: object = new Proxy(() => undefined, { get: () => pen, apply: () => pen, set: () => true });
  const measured = { width: 10, actualBoundingBoxAscent: 10 };
  const context = new Proxy({}, { get: (_, key) => (key === "measureText" ? () => measured : pen), set: () => true });
  const nothing = () => undefined;
  const parts = { append: nothing, addEventListener: nothing, replaceChildren: nothing, setAttribute: nothing, style: { setProperty: nothing } };
  const createElement = () => ({ width: 0, height: 0, getContext: () => context, ...parts });
  Object.assign(globalThis, { document: { createElement, createElementNS: createElement, fonts: { load: () => Promise.resolve([]) } } });
}
