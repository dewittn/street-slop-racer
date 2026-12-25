import { describe, expect, test } from "bun:test";
import tuning from "../../config/street-signs.json";
import { hangFor, layOutSigns, type SignShape } from "../../src/render/race/course/sign-layout";
import { signWords } from "../../src/render/race/course/sign-plate";
import { isFacingAhead, streetsToShow } from "../../src/render/race/course/street-signs";
import type { CrossStreet } from "../../src/world/cross-streets";

const NORTH = { x: 0, z: -1 };
const driver = { x: 0, y: 2, z: 0, forward: NORTH, tilt: 0, tanHalfFov: 0.6 };
const { next, later } = tuning.leastShare;
const KERB_M = 8;

function sign(metres: number, changes: Partial<SignShape> = {}): SignShape {
  const { hang = "right" } = changes;
  const x = { left: -KERB_M, middle: 0, right: KERB_M }[hang];
  return { at: { x, y: 0, z: -metres }, hang, metres, aspect: 4, leastShare: later, isLeaving: false, isHeldBack: false, ...changes };
}

function onScreen(shapes: SignShape[]) {
  return layOutSigns(shapes, driver).map(({ x, y, z, width, height, isHeldBack }) => {
    const scale = 1 / (Math.abs(z) * 2 * driver.tanHalfFov);
    return { middle: (y - driver.y) * scale, across: x * scale, width: width * scale, height: height * scale, away: Math.hypot(x, z), isHeldBack };
  });
}

test("street signs show while you look down the road, and go when you look to the side or back", () => {
  const east = Math.PI / 2;
  expect(isFacingAhead({ x: 1, z: 0.5 }, east)).toBe(true);
  expect(isFacingAhead({ x: 0, z: -1 }, east)).toBe(false);
  expect(isFacingAhead({ x: -1, z: 0 }, east)).toBe(false);
});

describe("street signs over their own streets", () => {
  test("keep a readable size however far away the street is", () => {
    for (const metres of [150, 300, 600]) expect(onScreen([sign(metres, { leastShare: next })])[0].height).toBeCloseTo(next, 2);
  });

  test("hang on the side their street is on, and leave the road ahead clear", () => {
    for (const metres of [60, 150, 400]) {
      const [left, right] = onScreen([sign(metres, { hang: "left" }), sign(metres, { hang: "right" })]);
      expect(left.across + left.width / 2).toBeLessThan(0);
      expect(right.across - right.width / 2).toBeGreaterThan(0);
      expect(left.middle).toBeCloseTo(right.middle, 5);
    }
  });

  test("slide outwards and up as the street comes closer, but stay below the panels at the top", () => {
    const [far] = onScreen([sign(200)]);
    const [near] = onScreen([sign(25)]);
    expect(near.across).toBeGreaterThan(far.across * 2);
    expect(near.middle).toBeGreaterThan(far.middle * 1.8);
    expect(near.middle + near.height / 2).toBeLessThan(tuning.highest / 2 + 1e-6);
  });

  test("follow the street when the road turns away", () => {
    const east = { x: 1, z: 0 };
    const [pose] = layOutSigns([sign(200, { hang: "middle" })], { ...driver, forward: { x: Math.SQRT1_2, z: -Math.SQRT1_2 } });
    expect(pose.x * east.x).toBeLessThan(1);
    expect(pose.z).toBeLessThan(-5);
  });

  test("a sign with no room left waits for the nearer one, and comes back only when there's enough room", () => {
    const wide = { aspect: 8 };
    const crowded = onScreen([sign(290, { ...wide, leastShare: next }), sign(300, wide), sign(300, { ...wide, hang: "left" })]);
    expect(crowded.map(({ isHeldBack }) => isHeldBack)).toEqual([false, true, false]);
    const alone = onScreen([sign(290, { ...wide, isLeaving: true }), sign(300, wide)]);
    expect(alone[1].isHeldBack).toBe(false);
    const nearly = [150, 170, 190, 210, 230, 250].find((metres) => !onScreen([sign(70), sign(metres)])[1].isHeldBack)!;
    expect(nearly).toBeDefined();
  });

  test("signs that are shown never cover each other", () => {
    const hangs = ["left", "right", "left", "right"] as const;
    for (const spacing of [40, 70, 100, 160]) {
      const shown = onScreen(hangs.map((hang, i) => sign(30 + i * spacing, { hang, leastShare: i === 0 ? next : later }))).filter(({ isHeldBack }) => !isHeldBack);
      shown.forEach((a, i) =>
        shown.slice(i + 1).forEach((b) => {
          const sideways = Math.abs(a.across - b.across) - (a.width + b.width) / 2;
          const upright = Math.abs(a.middle - b.middle) - (a.height + b.height) / 2;
          expect(Math.max(sideways, upright)).toBeGreaterThan(0);
        }),
      );
      expect(shown.length).toBeGreaterThanOrEqual(2);
    }
  });

  test("are drawn close by, so buildings farther off can't cut into them", () => {
    expect(onScreen([sign(400)])[0].away).toBeCloseTo(tuning.drawnAtM, 0);
  });

  test("streets that go both ways take turns on the left and right", () => {
    expect(hangFor({ side: "both" }, ["left"])).toBe("right");
    expect(hangFor({ side: "both" }, ["left", "right", "right"])).toBe("left");
    expect(hangFor({ side: "left" }, ["left", "left"])).toBe("left");
    expect(hangFor({ side: "ahead" }, [])).toBe("middle");
  });
});

test("an arrow says which way a street goes, unless it goes both ways", () => {
  expect(signWords({ name: "Hyde Street", side: "both" })).toBe("Hyde St");
  expect(signWords({ name: "Hyde Street", side: "left" })).toBe("← Hyde St");
  expect(signWords({ name: "Hyde Street", side: "right" })).toBe("Hyde St →");
  expect(signWords({ name: "Columbus Avenue", side: "ahead" })).toBe("↑ Columbus Ave");
});

describe("which streets get a sign", () => {
  const streets = [5, 90, 160, 260, 400, 500].map((metres) => ({ name: `Street ${metres}`, metres, side: "both", isRaised: false, at: { x: 0, z: -metres }, kerbs: {} }) as CrossStreet);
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
