import { describe, expect, test } from "bun:test";
import type { Route } from "../src/course/types";
import { StreetGuide } from "../src/sim/street-guide";
import type { Racer } from "../src/sim/types";
import { headingFor } from "../src/ui/hud/course-pointer";
import { formatClock } from "../src/ui/hud/clock-panel";
import { rushCallout } from "../src/ui/hud/rush-hud";
import { crossroads, flatCity } from "./flat-world";

describe("the Street Rush display", () => {
  test("the clock shows whole seconds, then tenths when time is low", () => {
    expect([75.2, 60, 10.4].map(formatClock)).toEqual(["1:16", "1:00", "0:11"]);
    expect([9.97, 3.04, 0].map(formatClock)).toEqual(["9.9", "3.0", "0.0"]);
  });

  test("reaching a corner calls out the time gained", () => {
    expect(rushCallout({ type: "corner", number: 3, seconds: 14, points: 620, multiplier: 1, isFlatOut: false })).toMatchObject({ title: "+14 s", detail: "+620 points" });
    const great = rushCallout({ type: "corner", number: 3, seconds: 16, points: 1060, multiplier: 1.3, isFlatOut: true });
    expect(great).toMatchObject({ title: "+16 s", detail: "Flat out!  +1,060 points  ×1.3" });
    expect(rushCallout({ type: "time-up", isCleared: false })?.title).toBe("TIME'S UP");
    expect(rushCallout({ type: "time-up", isCleared: true })?.title).toBe("EVERY CORNER!");
    expect(rushCallout({ type: "go" })).toBeUndefined();
  });

  test("the pointer names both streets of the next corner, shortened", () => {
    const corner = { streets: ["Hyde Street", "Columbus Avenue"], reachM: 20 };
    const route = { isOpen: true, isRush: true, gates: [{ kind: "start" }, { kind: "checkpoint", x: 0, z: -300, corner }] } as unknown as Route;
    const heading = headingFor(route, { nextGate: 1, distanceLeft: 340 } as Racer);
    expect(heading).toMatchObject({ streets: ["Hyde St", "Columbus Ave"], metres: 340, isAlert: false });
  });

  test("street signs ahead are marked when they name the destination", () => {
    const guide = new StreetGuide(flatCity(crossroads().elements as Parameters<typeof flatCity>[0], []), new Set());
    guide.wanted = ["North Street"];
    guide.update({ x: -100, z: 0, y: 100, heading: Math.PI / 2 });
    expect(guide.ahead).toMatchObject([{ name: "North Street", isWanted: true }]);
    guide.wanted = ["West Street"];
    guide.update({ x: -100, z: 0, y: 100, heading: Math.PI / 2 });
    expect(guide.ahead).toMatchObject([{ name: "North Street", isWanted: false }]);
  });
});
