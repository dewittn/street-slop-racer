import { describe, expect, test } from "bun:test";
import tuning from "../../config/street-signs.json";
import { signWords } from "../../src/render/race/course/sign-plate";
import { stackSigns, type SignShape } from "../../src/render/race/course/sign-stack";
import { streetsToShow } from "../../src/render/race/course/street-signs";
import type { CrossStreet } from "../../src/world/cross-streets";

const driver = { x: 0, y: 2, z: 0, tilt: 0, tanHalfFov: 0.6 };
const { next, later } = tuning.leastShare;

function sign(metres: number, changes: Partial<SignShape> = {}): SignShape {
  return { at: { x: 0, y: 0, z: -metres }, side: "both", metres, aspect: 4, leastShare: later, isLeaving: false, isCrowdedOut: false, ...changes };
}

function onScreen(shapes: SignShape[]) {
  return stackSigns(shapes, driver).map(({ x, y, z, width, height }) => {
    const scale = 1 / (Math.abs(z) * 2 * driver.tanHalfFov);
    return { middle: (y - driver.y) * scale, across: x * scale, width: width * scale, height: height * scale, away: Math.hypot(x, z) };
  });
}

describe("street signs over the road", () => {
  test("keep a readable size however far away the street is", () => {
    for (const metres of [150, 300, 600]) expect(onScreen([sign(metres, { leastShare: next })])[0].height).toBeCloseTo(next, 2);
  });

  test("grow and rise up close, but stay below the panels at the top", () => {
    const [far] = onScreen([sign(120)]);
    const [near] = onScreen([sign(15)]);
    expect(near.height).toBeGreaterThan(far.height * 1.5);
    expect(near.middle).toBeGreaterThan(far.middle * 1.8);
    expect(near.middle + near.height / 2).toBeCloseTo(tuning.highest / 2, 5);
  });

  test("stay above the horizon and never cover each other", () => {
    const signs = onScreen([sign(100, { leastShare: next }), sign(180), sign(260), sign(420)]);
    signs.forEach(({ middle, height }, i) => {
      expect(middle - height / 2).toBeGreaterThan(0);
      const farther = signs[i + 1];
      if (farther) expect(middle - height / 2).toBeGreaterThan(farther.middle + farther.height / 2);
    });
  });

  test("make room for the nearest one when they would reach the panels at the top", () => {
    const alleys = [sign(40, { leastShare: next }), sign(70), sign(100), sign(130), sign(160)];
    const crowded = (signs: SignShape[]) => stackSigns(signs, driver).map(({ isCrowdedOut }) => isCrowdedOut);
    const out = crowded(alleys);
    expect(out[0]).toBe(false);
    expect(out.at(-1)).toBe(true);
    expect(out).toEqual([...out].sort((a, b) => Number(a) - Number(b)));
    onScreen(alleys).forEach(({ middle, height }) => expect(middle + height / 2).toBeLessThan(tuning.highest / 2 + 1e-6));
    expect(crowded([sign(8, { isLeaving: true }), sign(200, { leastShare: next }), sign(300)])).toEqual([false, false, false]);
  });

  test("two streets at one crossing stand side by side", () => {
    const [left, right] = onScreen([sign(200, { side: "left" }), sign(200, { side: "right" })]);
    expect(left.middle).toBeCloseTo(right.middle, 5);
    expect(left.across + left.width / 2).toBeLessThan(0);
    expect(right.across - right.width / 2).toBeGreaterThan(0);
    expect(onScreen([sign(200, { side: "left" })])[0].across).toBeCloseTo(0, 5);
  });

  test("no signs overlap where three or more streets meet", () => {
    const [right, wide, both, left] = onScreen([
      sign(200, { side: "right" }),
      sign(200, { aspect: 6, leastShare: next }),
      sign(200),
      sign(200, { side: "left" }),
    ]);
    [left, wide, both, right].reduce((a, b) => {
      expect(a.across + a.width / 2).toBeLessThan(b.across - b.width / 2);
      return b;
    });
  });

  test("are drawn close by, so buildings farther off can't cut into them", () => {
    expect(onScreen([sign(400)])[0].away).toBeCloseTo(tuning.drawnAtM, 0);
  });
});

test("an arrow says which way a street goes, unless it goes both ways", () => {
  expect(signWords({ name: "Hyde Street", side: "both" })).toBe("Hyde St");
  expect(signWords({ name: "Hyde Street", side: "left" })).toBe("← Hyde St");
  expect(signWords({ name: "Hyde Street", side: "right" })).toBe("Hyde St →");
  expect(signWords({ name: "Columbus Avenue", side: "ahead" })).toBe("↑ Columbus Ave");
});

describe("which streets get a sign", () => {
  const streets = [5, 90, 160, 260, 400, 500].map((metres) => ({ name: `Street ${metres}`, metres, side: "both", isRaised: false, at: { x: 0, z: -metres } }) as CrossStreet);
  const shown = (speed: number, state = {}) =>
    streetsToShow(streets, { vehicle: { vx: speed, vz: 0 }, isWrecked: false, finishTime: undefined, ...state }).map(({ metres }) => metres);

  test("the faster you go, the farther ahead they go up", () => {
    expect(shown(0)).toEqual([90, 160]);
    expect(shown(70)).toEqual([90, 160, 260]);
    expect(shown(112)).toEqual([90, 160, 260, 400]);
  });

  test("none after a wreck or the finish", () => {
    expect(shown(70, { isWrecked: true })).toEqual([]);
    expect(shown(0, { finishTime: 61 })).toEqual([]);
  });
});
