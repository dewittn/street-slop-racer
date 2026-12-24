import { describe, expect, test } from "bun:test";
import settings from "../../config/replay.json";
import type { Film } from "../../src/replay/film";
import { findHighlights } from "../../src/replay/highlights";
import type { PlayerPath } from "../../src/replay/player-path";
import type { RaceEvent, TakedownEvent } from "../../src/sim/types";

const takedown: TakedownEvent = { type: "takedown", byId: 0, by: "You", victimId: 2, victim: "Dot", isByPlayer: true, isOfPlayer: false };

function kindsIn(...events: RaceEvent[]): string[] {
  const film = { frames: 0, events: events.map((event) => ({ at: 5, event })) } as unknown as Film;
  return findHighlights({ film, at: () => ({ x: 0, z: 0 }) } as unknown as PlayerPath).map(({ kind }) => kind);
}

function driftFor(seconds: number) {
  const frameSeconds = 0.1;
  const frames = Math.round(seconds / frameSeconds) + 2;
  const film = { frames, frameSeconds, events: [], timeOf: (frame: number) => frame * frameSeconds, playerHas: (frame: number) => frame > 0 };
  return findHighlights({ film } as unknown as PlayerPath);
}

describe("moments the replay cameras look for", () => {
  test("your takedowns are among them", () => {
    expect(kindsIn(takedown)).toEqual(["takedown"]);
  });

  test("a takedown of you is left to the wreck it caused", () => {
    expect(kindsIn({ ...takedown, isByPlayer: false, isOfPlayer: true })).toEqual([]);
  });

  test("a drift is one of them, and a very long one counts for its end", () => {
    const { before, after, mostSeconds } = settings.highlights.drift;
    const [short] = driftFor(2);
    expect(short.to - short.from).toBeCloseTo(before + 2 + after);
    const [long, ...others] = driftFor(40);
    expect(others).toHaveLength(0);
    expect(long.at).toBeCloseTo(40.1);
    expect(long.to - long.from).toBeCloseTo(before + mostSeconds + after);
    expect(long.to - long.from).toBeLessThan(settings.cutting.longest);
  });
});
