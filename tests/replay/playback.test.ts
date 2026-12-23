import { describe, expect, test } from "bun:test";
import { Playback } from "../../src/replay/playback";
import { CAMERA_CHOICES, ShotPlan } from "../../src/replay/shot-plan";
import type { Shot, ShotKind } from "../../src/replay/shots";

const reel = { startsAt: 2, endsAt: 42 };

describe("playing a replay", () => {
  test("runs at the chosen speed, between the slowest and the fastest", () => {
    const playback = new Playback(reel);
    expect(playback.advance(1)).toBe(1);
    playback.changeSpeed(1);
    expect(playback.speed).toBe(2);
    expect(playback.advance(1)).toBe(2);
    for (let i = 0; i < 9; i++) playback.changeSpeed(-1);
    expect(playback.speed).toBe(0.1);
    for (let i = 0; i < 9; i++) playback.changeSpeed(1);
    expect(playback.speed).toBe(4);
  });

  test("stands still while paused", () => {
    const playback = new Playback(reel);
    playback.togglePause();
    expect(playback.advance(1)).toBe(0);
    playback.togglePause();
    expect(playback.advance(1)).toBe(1);
  });

  test("pauses at the end, and plays again from the start", () => {
    const playback = new Playback(reel);
    playback.advance(100);
    expect(playback.time).toBe(42);
    expect(playback.isPaused).toBe(true);
    playback.togglePause();
    expect(playback.isPaused).toBe(false);
    expect(playback.time).toBe(2);
  });

  test("skips and seeks within the race, and reports each jump once", () => {
    const playback = new Playback(reel);
    playback.takeJump();
    playback.skip(1);
    expect(playback.time).toBe(12);
    expect([playback.takeJump(), playback.takeJump()]).toEqual([true, false]);
    playback.skip(-1);
    playback.skip(-1);
    expect(playback.time).toBe(2);
    playback.seek(0.5);
    expect(playback.time).toBe(22);
    expect(playback.share).toBe(0.5);
  });
});

describe("the shot plan", () => {
  const asked: (readonly ShotKind[] | undefined)[] = [];
  let made = 0;
  const director = {
    *plan(kinds?: readonly ShotKind[]): Generator<Shot> {
      asked.push(kinds);
      for (let from = 0; from < 100; from += 5) {
        made++;
        const span = { from, to: from + 5 };
        yield { ...span, kind: kinds?.[0] ?? "lead", subject: "plain", scene: span, height: 1 };
      }
    },
  };

  test("plans only as far as needed, and finds earlier shots again", () => {
    const plan = new ShotPlan(director);
    expect(plan.shotAt(12).from).toBe(10);
    expect(made).toBe(3);
    expect(plan.shotAt(3).from).toBe(0);
    expect(made).toBe(3);
    expect(plan.shotAt(500).to).toBe(100);
  });

  test("goes round every camera and back to TV", () => {
    const plan = new ShotPlan(director);
    const seen = CAMERA_CHOICES.map(() => {
      plan.shotAt(1);
      plan.next();
      return plan.choice;
    });
    expect(new Set(seen).size).toBe(CAMERA_CHOICES.length);
    expect(plan.choice).toBe("tv");
    expect(asked).toContainEqual(["helicopter"]);
  });
});
