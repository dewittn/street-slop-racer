import { describe, expect, test } from "bun:test";
import { LOOK_AHEAD, LookAround, type Look } from "../../src/render/race/look-around";

const FRAME = 1 / 60;
const BEHIND: Look = { turn: Math.PI, isCut: true };

function hold(view: LookAround, look: Look, seconds: number): number[] {
  return Array.from({ length: Math.round(seconds / FRAME) }, () => {
    view.update(look, FRAME);
    return view.turn;
  });
}

describe("looking around", () => {
  test("the view swings to the side and comes back to the road", () => {
    const view = new LookAround();
    const swing = hold(view, { turn: 1.4, isCut: false }, 1);
    expect(swing[0]).toBeGreaterThan(0);
    expect(swing[0]).toBeLessThan(0.5);
    expect(view.turn).toBeCloseTo(1.4, 2);
    hold(view, LOOK_AHEAD, 1.5);
    expect(view.turn).toBe(0);
  });

  test("the button cuts to the rear view and back without a swing", () => {
    const view = new LookAround();
    view.update(BEHIND, FRAME);
    expect(Math.abs(view.turn)).toBeCloseTo(Math.PI, 5);
    view.update(LOOK_AHEAD, FRAME);
    expect(view.turn).toBe(0);
  });

  test("a stick that wavers around straight back doesn't spin the view around", () => {
    const view = new LookAround();
    hold(view, { turn: 3.1, isCut: false }, 1);
    const turns = hold(view, { turn: -3.1, isCut: false }, 0.5);
    for (const turn of turns) expect(Math.abs(turn)).toBeGreaterThan(3);
  });
});
