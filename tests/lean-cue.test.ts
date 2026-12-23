import { describe, expect, test } from "bun:test";
import duels from "../config/duels.json";
import type { Racer, RaceEvent } from "../src/sim/types";
import { LeanWarning, sideOf } from "../src/ui/hud/lean-cue";

const { warnSeconds, leanSeconds } = duels.lean;
const horn: RaceEvent = { type: "horn", racerId: 2 };
const racer = (id: number, x: number, z: number, changes: Partial<Racer> = {}) =>
  ({ id, name: id === 2 ? "Dot" : "You", isWrecked: false, vehicle: { x, z, heading: 0 }, ...changes }) as Racer;

describe("the warning about a pushy rival", () => {
  test("names the rival and the side it's on until the lean is over", () => {
    const [player, dot] = [racer(0, 0, 0), racer(2, -3, 0)];
    const warning = new LeanWarning();
    const view = { player, racers: [player, dot] };
    expect(warning.update(view, [], 0.1)).toBeUndefined();
    expect(warning.update(view, [horn], 0.1)).toEqual({ name: "Dot", side: "left" });
    dot.vehicle.x = 3;
    expect(warning.update(view, [], warnSeconds)).toEqual({ name: "Dot", side: "right" });
    expect(warning.update(view, [], leanSeconds)).toBeUndefined();
  });

  test("the side is the player's own left or right, whichever way they face", () => {
    const south = racer(0, 0, 0, { vehicle: { x: 0, z: 0, heading: Math.PI } as Racer["vehicle"] });
    expect(sideOf(south, racer(2, -3, 0))).toBe("right");
    const east = racer(0, 0, 0, { vehicle: { x: 0, z: 0, heading: Math.PI / 2 } as Racer["vehicle"] });
    expect(sideOf(east, racer(2, 0, -3))).toBe("left");
  });

  test("goes away when either car wrecks or the player finishes", () => {
    const after = (player: Partial<Racer>, dot: Partial<Racer>) => {
      const racers = [racer(0, 0, 0, player), racer(2, 3, 0, dot)];
      return new LeanWarning().update({ player: racers[0], racers }, [horn], 0.1);
    };
    expect(after({}, { isWrecked: true })).toBeUndefined();
    expect(after({ isWrecked: true }, {})).toBeUndefined();
    expect(after({ finishTime: 60 }, {})).toBeUndefined();
  });
});
