import { describe, expect, test } from "bun:test";
import type { StyleView } from "../src/sim/types";
import { endedChain, runningChain } from "../src/ui/hud/chain-panel";
import { styleFacts } from "../src/ui/hud/style-summary";

const idle: StyleView = { score: 0, bestChain: 0, bestChainScore: 0, takedowns: 0, moves: 0, multiplier: 0, points: 0, timeLeft: 0 };

describe("chain readout", () => {
  test("shows the last move, the multiplier and what the chain is worth now", () => {
    const view: StyleView = { ...idle, moves: 3, multiplier: 3, points: 1450, timeLeft: 0.5, lastMove: { move: "bigAir", points: 480 } };
    expect(runningChain(view)).toEqual({ state: "running", move: "BIG AIR +480", multiplier: "x3", worth: "4,350" });
    expect(runningChain(idle)).toBeUndefined();
  });

  test("says whether a real chain was banked or lost, and stays quiet about a single move", () => {
    const end = { type: "chain-end", isBanked: true, moves: 4, multiplier: 4, score: 5200, boost: 0.15 } as const;
    expect(endedChain(end)).toMatchObject({ state: "banked", move: "CHAIN BANKED, +15% BOOST", worth: "5,200" });
    expect(endedChain({ ...end, isBanked: false })).toMatchObject({ state: "lost", move: "CHAIN LOST" });
    expect(endedChain({ ...end, moves: 1 })).toBeUndefined();
  });
});

describe("results", () => {
  const view: StyleView = { ...idle, score: 12400, bestChain: 5, bestChainScore: 9000, takedowns: 2 };
  const labels = (style: StyleView, hasRivals: boolean) => styleFacts(style, hasRivals).map(({ label, value }) => `${label}: ${value}`);

  test("list takedowns, the best chain and the style score", () => {
    expect(labels(view, true)).toEqual(["Takedowns: 2", "Best chain: x5, 9,000", "Style score: 12,400"]);
  });

  test("leave out what can't have happened", () => expect(labels(idle, false)).toEqual(["Style score: 0"]));
});
