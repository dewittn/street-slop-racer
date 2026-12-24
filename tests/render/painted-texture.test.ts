import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { onceFontLoads, paintedTexture, repaint } from "../../src/render/painted-texture";
import { createPlateGlyphs } from "../../src/render/race/cars/plate-glyphs";

const browser = globalThis as { document?: unknown; reportError?: (error: unknown) => void };
const { document: realDocument, reportError: realReport } = browser;
let hasContext = true;
let loadFont = () => Promise.resolve([]);

beforeEach(() => {
  hasContext = true;
  loadFont = () => Promise.resolve([]);
  const createElement = () => ({ width: 0, height: 0, getContext: () => (hasContext ? {} : null) });
  browser.document = { createElement, fonts: { load: () => loadFont() } };
});

afterEach(() => void Object.assign(browser, { document: realDocument, reportError: realReport }));

describe("a painted texture", () => {
  test("is painted at its size, and again when asked", () => {
    const sizes: number[][] = [];
    const paint = (_context: unknown, ...size: number[]) => void sizes.push(size);
    const texture = paintedTexture(40, 20, paint);
    const { version } = texture;
    repaint(texture, paint);
    expect(sizes).toEqual([[40, 20], [40, 20]]);
    expect(texture.version).toBeGreaterThan(version);
  });

  test("says so when the browser gives it no canvas, and so do number plates", () => {
    hasContext = false;
    expect(() => paintedTexture(1, 1, () => undefined)).toThrow("refused to create a canvas");
    expect(createPlateGlyphs).toThrow("refused to create a canvas");
  });
});

test("a font that doesn't load is reported instead of ignored", async () => {
  const problem = new Error("no font");
  loadFont = () => Promise.reject(problem);
  browser.reportError = () => undefined;
  const reported = spyOn(browser as Required<typeof browser>, "reportError");
  let isPainted = false;
  onceFontLoads("900 10px Overpass", () => (isPainted = true));
  await Bun.sleep(0);
  expect(reported).toHaveBeenCalledWith(problem);
  expect(isPainted).toBe(false);
});
