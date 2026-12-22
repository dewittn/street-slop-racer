import { describe, expect, test } from "bun:test";
import type { Route } from "../src/course/types";
import type { Racer } from "../src/sim/types";
import type { RoadHit } from "../src/world/road-index";
import { calloutFor } from "../src/ui/hud/callouts";
import { dashFill, formatTime, ordinal, toDisplaySpeed } from "../src/ui/hud/format";
import { standings } from "../src/ui/hud/overlays";
import { currentLap, currentLapSeconds, gateProgress, pickStreet } from "../src/ui/hud/race-state";

function racer(values: Partial<Racer> = {}): Racer {
  return { nextGate: 1, lap: 1, lapTimes: [], place: 1, ...values } as Racer;
}

function route(isCircuit: boolean, gates: number, laps = 1): Route {
  return { isCircuit, laps, gates: new Array(gates).fill({}) } as Route;
}

function hit(name: string, distance: number): RoadHit {
  return { edge: { name, halfWidth: 8 }, distance, s: 0, side: 0 } as RoadHit;
}

describe("format", () => {
  test("times, places, speeds and dashes", () => {
    expect(formatTime(0)).toBe("0:00.00");
    expect(formatTime(65.4)).toBe("1:05.40");
    expect(formatTime(59.999)).toBe("0:59.99");
    expect([1, 2, 3, 4, 11, 21].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "21st"]);
    expect(toDisplaySpeed(-10, 3.6)).toBe(36);
    expect([0, 5, 9].map((i) => dashFill(0.55, i, 10))).toEqual([1, 0.5, 0]);
  });
});

describe("race state", () => {
  test("gates passed count from the start line to the finish gate", () => {
    expect(gateProgress(route(true, 4), racer({ nextGate: 1 }))).toEqual({ passed: 0, total: 3 });
    expect(gateProgress(route(true, 4), racer({ nextGate: 3 }))).toEqual({ passed: 2, total: 3 });
    expect(gateProgress(route(false, 4), racer({ finishTime: 9 }))).toEqual({ passed: 3, total: 3 });
  });

  test("lap number and running lap time", () => {
    expect(currentLap(route(true, 4, 2), racer({ lap: 3, lapTimes: [10, 11] }))).toBe(2);
    expect(currentLapSeconds(25, racer({ lapTimes: [10, 11] }))).toBe(4);
  });

  test("the current street sticks through a junction", () => {
    const hits = [hit("Hyde Street", 1), hit("Lombard Street", 3), hit("Far Street", 12)];
    expect(pickStreet("Lombard Street", hits)).toBe("Lombard Street");
    expect(pickStreet("Far Street", hits)).toBe("Hyde Street");
    expect(pickStreet("Lombard Street", [hit("", 1)])).toBe("Lombard Street");
  });
});

describe("callouts", () => {
  test("lap, final lap and finish line", () => {
    expect(calloutFor({ type: "lap", lap: 1, seconds: 61 }, 3)?.title).toBe("LAP 2");
    expect(calloutFor({ type: "lap", lap: 2, seconds: 61 }, 3)?.title).toBe("FINAL LAP");
    expect(calloutFor({ type: "lap", lap: 3, seconds: 61 }, 3)).toBeUndefined();
  });

  test("near miss chains, air time and other racers", () => {
    expect(calloutFor({ type: "near-miss", count: 3 }, 1)?.title).toBe("NEAR MISS x3");
    expect(calloutFor({ type: "landing", racerId: 0, airTime: 1.4, isPlayer: true }, 1)?.title).toBe("BIG AIR");
    expect(calloutFor({ type: "landing", racerId: 0, airTime: 0.2, isPlayer: true }, 1)).toBeUndefined();
    expect(calloutFor({ type: "landing", racerId: 2, airTime: 2, isPlayer: false }, 1)).toBeUndefined();
    expect(calloutFor({ type: "drift-end", score: 0, seconds: 1 }, 1)).toBeUndefined();
  });

  test("results are ordered by place", () => {
    expect(standings([racer({ place: 2 }), racer({ place: 1 })]).map(({ place }) => place)).toEqual([1, 2]);
  });
});
