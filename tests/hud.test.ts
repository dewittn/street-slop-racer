import { describe, expect, test } from "bun:test";
import type { Route } from "../src/course/types";
import type { RaceEvent, Racer } from "../src/sim/types";
import { calloutFor } from "../src/ui/hud/callouts";
import { dashFill, formatGap, formatTime, ordinal } from "../src/ui/hud/format";
import { checkpointsPassed, easeAngle, pinToRim, relativeBearing, targetOf, wrapAngle } from "../src/ui/hud/open-state";
import { headingFor } from "../src/ui/hud/course-pointer";
import { onMap } from "../src/ui/hud/map-gates";
import { standings } from "../src/ui/hud/overlays";
import { draftReadout } from "../src/ui/hud/stunt-readout";
import { currentLap, currentLapSeconds, gateProgress } from "../src/ui/hud/race-state";

function racer(values: Partial<Racer> = {}): Racer {
  return { nextGate: 1, lap: 1, lapTimes: [], place: 1, ...values } as Racer;
}

function route(isCircuit: boolean, gates: number, laps = 1): Route {
  const kinds = Array.from({ length: gates }, (_, i) => ({ kind: i === 0 ? "start" : i === gates - 1 ? "finish" : "checkpoint" }));
  return { isCircuit, laps, isOpen: false, gates: kinds } as Route;
}

describe("format", () => {
  test("times, places, speeds and dashes", () => {
    expect(formatTime(0)).toBe("0:00.00");
    expect(formatTime(65.4)).toBe("1:05.40");
    expect(formatTime(59.999)).toBe("0:59.99");
    expect([1, 2, 3, 4, 11, 21].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "21st"]);
    expect([-0.42, 0, 0.004, 1.1].map(formatGap)).toEqual(["−0.42", "−0.00", "+0.00", "+1.10"]);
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
});

describe("missed checkpoints", () => {
  const vehicle = { x: 0, z: 0, heading: 0 } as Racer["vehicle"];
  const course = { ...route(false, 4) };
  course.gates.forEach((gate) => Object.assign(gate, { x: 30, z: 40 }));

  test("the arrow appears only while something is wrong", () => {
    expect(headingFor(course, racer({ vehicle }))).toBeUndefined();
    const heading = headingFor(course, racer({ vehicle, courseAlert: "missed-gate" }));
    expect(heading).toMatchObject({ metres: 50, label: "Missed", isAlert: true, canReturn: true });
    expect(headingFor(course, racer({ vehicle, courseAlert: "missed-gate", finishTime: 9 }))).toBeUndefined();
  });

  test("open races always show the arrow, and turn it into a warning", () => {
    const open = { ...course, isOpen: true };
    expect(headingFor(open, racer({ vehicle, distanceLeft: 700 }))).toMatchObject({ metres: 700, isAlert: false });
    expect(headingFor(open, racer({ vehicle, courseAlert: "missed-gate" }))).toMatchObject({ isAlert: true, canReturn: false });
  });

  test("a free drive has nothing to point at", () => {
    expect(headingFor({ ...course, isOpen: true, isFree: true }, racer({ vehicle, distanceLeft: 0 }))).toBeUndefined();
  });

  test("the callout names what was missed", () => {
    const titleFor = (nextGate: number) => calloutFor({ type: "course-alert", alert: "missed-gate", nextGate }, course)?.title;
    expect(titleFor(1)).toBe("MISSED CHECKPOINT");
    expect(titleFor(3)).toBe("MISSED THE FINISH");
    expect(calloutFor({ type: "course-alert", alert: "off-course", nextGate: 1 }, course)?.title).toBe("OFF COURSE");
  });
});

describe("callouts", () => {
  test("a wreck in a free drive doesn't mention a course", () => {
    const wreck = { type: "crash", isPlayer: true, isWreck: true } as RaceEvent;
    expect(calloutFor(wreck, route(false, 2))?.detail).toContain("course");
    expect(calloutFor(wreck, { ...route(false, 2), isFree: true })?.detail).not.toContain("course");
  });

  test("lap, final lap and finish line", () => {
    expect(calloutFor({ type: "lap", lap: 1, seconds: 61 }, route(true, 4, 3))?.title).toBe("LAP 2");
    expect(calloutFor({ type: "lap", lap: 2, seconds: 61 }, route(true, 4, 3))?.title).toBe("FINAL LAP");
    expect(calloutFor({ type: "lap", lap: 3, seconds: 61 }, route(true, 4, 3))).toBeUndefined();
  });

  test("only the player's own wreck, and no banners for small moves", () => {
    const crash = { type: "crash", racerId: 0, at: { x: 0, y: 0, z: 0 }, velocity: { x: 0, z: 0 }, severity: 1, isPlayer: true } as const;
    expect(calloutFor({ ...crash, isWreck: true }, route(false, 2))?.title).toBe("WRECKED");
    expect(calloutFor({ ...crash, isWreck: false }, route(false, 2))).toBeUndefined();
    expect(calloutFor({ ...crash, isWreck: true, isPlayer: false }, route(false, 2))).toBeUndefined();
    expect(calloutFor({ type: "landing", racerId: 0, airTime: 2, isPlayer: true }, route(false, 2))).toBeUndefined();
    expect(calloutFor({ type: "near-miss", count: 1 }, route(false, 2))).toBeUndefined();
  });

  test("takedowns name the other driver, whoever won the fight", () => {
    const takedown = { type: "takedown", byId: 0, by: "You", victimId: 1, victim: "Big Lou", isByPlayer: true, isOfPlayer: false } as const;
    expect(calloutFor(takedown, route(false, 2))).toMatchObject({ title: "TAKEDOWN", detail: "Big Lou wrecked, +50% boost", tone: "takedown" });
    const suffered = { ...takedown, by: "Big Lou", victim: "You", isByPlayer: false, isOfPlayer: true };
    expect(calloutFor(suffered, route(false, 2))).toMatchObject({ title: "TAKEN DOWN", detail: "by Big Lou" });
    expect(calloutFor({ ...suffered, isOfPlayer: false }, route(false, 2))).toBeUndefined();
  });

  test("the slipstream readout says when to pull out", () => {
    expect([0.05, 0.5, 1, 1.6].map(draftReadout)).toEqual([undefined, "50%", "PULL OUT!", undefined]);
  });

  test("results are ordered by place", () => {
    expect(standings([racer({ place: 2 }), racer({ place: 1 })]).map(({ place }) => place)).toEqual([1, 2]);
  });
});

describe("open race", () => {
  const north = { x: 0, z: 0, heading: 0 };
  const degrees = (angle: number) => Math.round((angle * 180) / Math.PI);

  test("the arrow is relative to the car's heading", () => {
    expect(degrees(relativeBearing(north, { x: 0, z: -10 }))).toBe(0);
    expect(degrees(relativeBearing(north, { x: 10, z: 0 }))).toBe(90);
    expect(degrees(relativeBearing({ ...north, heading: Math.PI / 2 }, { x: 0, z: -10 }))).toBe(-90);
    expect(degrees(relativeBearing({ ...north, heading: 4 * Math.PI }, { x: 10, z: 0 }))).toBe(90);
  });

  test("the arrow takes the short way across the back and never unwinds", () => {
    const behind = (179 * Math.PI) / 180;
    const next = easeAngle(behind, -behind, 0.05);
    expect(next).toBeGreaterThan(behind);
    expect(next - behind).toBeLessThan((2 * Math.PI) / 180);
    expect(degrees(wrapAngle(easeAngle(behind, -behind, 10)))).toBe(-179);
    expect(easeAngle(1, 2, 0)).toBe(1);
  });

  test("the target is the next checkpoint, then the finish", () => {
    const course = route(false, 4);
    expect(targetOf(course, racer({ nextGate: 1 }))).toMatchObject({ isFinish: false, number: 1, checkpoints: 2 });
    expect(targetOf(course, racer({ nextGate: 3 }))).toMatchObject({ isFinish: true, number: 3 });
    expect(targetOf(route(false, 2), racer({ nextGate: 1 }))).toMatchObject({ isFinish: true, checkpoints: 0 });
    expect(checkpointsPassed(course, racer({ nextGate: 3 }))).toBe(2);
    expect(checkpointsPassed(course, racer({ finishTime: 4 }))).toBe(2);
  });

  test("checkpoint callouts only for open races, and not at the finish", () => {
    const open = { ...route(false, 4), isOpen: true };
    expect(calloutFor({ type: "gate", index: 1, total: 3 }, open)?.detail).toBe("1 of 2");
    expect(calloutFor({ type: "gate", index: 2, total: 3 }, open)?.detail).toBe("2 of 2. Finish next!");
    expect(calloutFor({ type: "gate", index: 3, total: 3 }, open)).toBeUndefined();
    expect(calloutFor({ type: "gate", index: 1, total: 3 }, route(false, 4))).toBeUndefined();
  });

  test("an off-map target is pinned to the rim in the right direction", () => {
    const frame = { centre: { x: 100, z: 100 }, anchor: { x: 100, z: 120 }, radius: 100, scale: 1, ratio: 1 };
    const ahead = onMap({ x: 50, z: 0 }, { x: 0, z: 0, heading: Math.PI / 2 }, frame);
    expect([Math.round(ahead.x), Math.round(ahead.z)]).toEqual([100, 70]);
    expect(pinToRim({ x: 100, z: -500 }, frame.centre, 90)).toEqual({ x: 100, z: 10, isPinned: true });
    expect(pinToRim({ x: 110, z: 100 }, frame.centre, 90).isPinned).toBe(false);
  });
});
