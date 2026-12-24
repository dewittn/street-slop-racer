import { describe, expect, test } from "bun:test";
import settings from "../../config/online.json";
import { poseOf, shortestTurn, Slack, type Pose } from "../../src/online/slack";

const ZERO: Pose = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0 };

describe("hiding a correction", () => {
  test("shows the old place first and slides to the new one", () => {
    const slack = new Slack();
    const shown = { ...ZERO };
    slack.take({ ...ZERO, x: 1 }, ZERO);
    slack.show(ZERO, shown);
    expect(shown.x).toBe(1);
    slack.ease(settings.smoothing.seconds * 5);
    slack.show(ZERO, shown);
    expect(shown.x).toBeLessThan(0.01);
  });

  test("goes straight to a place that's far away", () => {
    const slack = new Slack();
    const shown = { ...ZERO };
    slack.take({ ...ZERO, x: settings.smoothing.jumpM + 1, heading: 1 }, ZERO);
    slack.show(ZERO, shown);
    expect(shown).toEqual(ZERO);
  });

  test("turns the short way round", () => {
    expect(shortestTurn(Math.PI * 1.5)).toBeCloseTo(-Math.PI / 2);
    expect(poseOf({ ...ZERO, x: 2, extra: 1 } as Pose)).toEqual({ ...ZERO, x: 2 });
  });
});
