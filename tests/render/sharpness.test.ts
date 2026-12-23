import { describe, expect, test } from "bun:test";
import look from "../../config/race-look.json";
import { Sharpness } from "../../src/render/race/picture/sharpness";

const { levels, sharperAfterSeconds, patienceGrowth } = look.renderer.sharpness;
const SMOOTH = 1 / 60;

function play(sharpness: Sharpness, seconds: number, frameSeconds: number | ((share: number) => number)): number {
  let changes = 0;
  for (let t = 0; t < seconds; ) {
    const frame = typeof frameSeconds === "number" ? frameSeconds : frameSeconds(sharpness.share);
    if (sharpness.watch(frame)) changes++;
    t += frame;
  }
  return changes;
}

describe("picture sharpness", () => {
  test("stays full while the game runs smoothly", () => {
    const sharpness = new Sharpness();
    expect(play(sharpness, 60, SMOOTH)).toBe(0);
    expect(play(sharpness, 60, 1 / 120)).toBe(0);
    expect(sharpness.share).toBe(1);
  });

  test("ignores a rare late frame and a pause", () => {
    const sharpness = new Sharpness();
    for (let i = 0; i < 20; i++) {
      play(sharpness, 0.5, SMOOTH);
      sharpness.watch(0.04);
      sharpness.watch(3);
    }
    expect(sharpness.share).toBe(1);
  });

  test("drops until the game keeps up, within a few seconds", () => {
    const sharpness = new Sharpness();
    const enough = levels[2];
    play(sharpness, 4, (share) => (share > enough ? 1 / 40 : SMOOTH));
    expect(sharpness.share).toBe(enough);
  });

  test("drops when one frame in seven is late, which looks like stutter", () => {
    const sharpness = new Sharpness();
    for (let i = 0; i < 180; i++) sharpness.watch(i % 7 === 0 ? 2 * SMOOTH : SMOOTH);
    expect(sharpness.share).toBeLessThan(1);
  });

  test("never drops below the lowest level", () => {
    const sharpness = new Sharpness();
    play(sharpness, 30, 1 / 20);
    expect(sharpness.share).toBe(levels[levels.length - 1]);
  });

  test("gets sharp again once there is room", () => {
    const sharpness = new Sharpness();
    play(sharpness, 3, 1 / 30);
    play(sharpness, (sharperAfterSeconds + 1) * levels.length, SMOOTH);
    expect(sharpness.share).toBe(1);
  });

  test("tries less and less often when sharper is too slow", () => {
    const sharpness = new Sharpness();
    const machine = (share: number) => (share === 1 ? 1 / 45 : SMOOTH);
    const firstMinutes = play(sharpness, 180, machine);
    expect(play(sharpness, 180, machine)).toBeLessThan(firstMinutes);
    expect(firstMinutes).toBeLessThan(2 + (2 * 180) / (sharperAfterSeconds * patienceGrowth));
  });
});
