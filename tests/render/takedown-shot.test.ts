import { expect, test } from "bun:test";
import look from "../../config/race-look.json";
import race from "../../config/race.json";
import { SlowMotion } from "../../src/app/slow-motion";
import { TakedownShot } from "../../src/render/race/takedown-shot";
import type { RaceEvent } from "../../src/sim/types";

const { lead } = look.camera.takedownShot;
const { holdSeconds, easeSeconds } = race.takedownSlowMotion;
const FRAME = 1 / 60;
const ME = { x: 0, z: 0 };
const NORTH = 0;

type Frame = { at: number; pace: number; turn: number };

function film(victimAt: (seconds: number) => { x: number; z: number }): Frame[] {
  const motion = new SlowMotion();
  const shot = new TakedownShot();
  const victim = victimAt(0);
  motion.watch([{ type: "takedown", isByPlayer: true } as RaceEvent]);
  shot.begin(victim);
  const frames: Frame[] = [];
  for (let at = 0; at < holdSeconds + easeSeconds + 0.5; at += FRAME) {
    Object.assign(victim, victimAt(at));
    shot.update(ME, NORTH, motion.scale(FRAME));
    frames.push({ at, pace: motion.pace, turn: shot.turn });
  }
  expect(shot.isOn).toBe(false);
  return frames;
}

const biggestStep = (frames: Frame[]) => Math.max(...frames.slice(1).map(({ turn }, i) => Math.abs(turn - frames[i].turn)));

test("the camera turns to the side the rival is on, and holds there while time is slow", () => {
  for (const side of [-1, 1]) {
    const frames = film(() => ({ x: 3 * side, z: 0 }));
    const held = frames.filter(({ at }) => at > holdSeconds / 2 && at < holdSeconds);
    for (const { turn } of held) expect(turn).toBeCloseTo((Math.PI / 2 - lead) * side, 1);
  }
});

test("it turns the short way to a rival that's a little behind you", () => {
  for (const side of [-1, 1]) for (const { turn } of film(() => ({ x: 3 * side, z: 1 }))) expect(Math.abs(turn)).toBeLessThan(Math.PI / 2);
});

test("it looks at the road again before time is back to normal", () => {
  const frames = film(() => ({ x: 3, z: 0 }));
  const back = frames.find(({ at, turn }) => at > holdSeconds && turn === 0);
  expect(back?.pace).toBeLessThan(0.95);
});

test("it never jumps, also when the rival drops behind you or crosses in front", () => {
  expect(biggestStep(film((t) => ({ x: 3 - t * 2, z: t * 6 })))).toBeLessThan(0.12);
  expect(biggestStep(film((t) => ({ x: 2 - t * 3, z: -4 })))).toBeLessThan(0.12);
});

test("it stays behind your car when you hit a rival straight ahead", () => {
  expect(film(() => ({ x: 0.2, z: -5 })).every(({ turn }) => Math.abs(turn) < 1e-9)).toBe(true);
});
