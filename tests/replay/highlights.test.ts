import { describe, expect, test } from "bun:test";
import type { Film } from "../../src/replay/film";
import { findHighlights } from "../../src/replay/highlights";
import type { PlayerPath } from "../../src/replay/player-path";
import type { RaceEvent, TakedownEvent } from "../../src/sim/types";

const takedown: TakedownEvent = { type: "takedown", byId: 0, by: "You", victimId: 2, victim: "Dot", isByPlayer: true, isOfPlayer: false };

function kindsIn(...events: RaceEvent[]): string[] {
  const film = { frames: 0, events: events.map((event) => ({ at: 5, event })) } as unknown as Film;
  return findHighlights({ film, at: () => ({ x: 0, z: 0 }) } as unknown as PlayerPath).map(({ kind }) => kind);
}

describe("moments the replay cameras look for", () => {
  test("your takedowns are among them", () => {
    expect(kindsIn(takedown)).toEqual(["takedown"]);
  });

  test("a takedown of you is left to the wreck it caused", () => {
    expect(kindsIn({ ...takedown, isByPlayer: false, isOfPlayer: true })).toEqual([]);
  });
});
