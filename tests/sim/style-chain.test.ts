import { describe, expect, test } from "bun:test";
import rules from "../../config/scoring.json";
import { StyleChain } from "../../src/sim/style-chain";
import type { ChainEndEvent, RaceEvent } from "../../src/sim/types";

const { windowSeconds, mostMultiplier, points, boostPerExtraMove, mostBoost, minAirSeconds, bigAirSeconds } = rules.chain;
const nearMiss: RaceEvent = { type: "near-miss", count: 1 };
const drift: RaceEvent = { type: "drift-end", score: 700, seconds: 2 };
const takedown = { type: "takedown", byId: 0, by: "You", victimId: 1, victim: "Dot", isByPlayer: true, isOfPlayer: false } as const;
const wreck = { type: "crash", racerId: 0, isPlayer: true, isWreck: true } as RaceEvent;
const finish: RaceEvent = { type: "finish", racerId: 0, place: 1, seconds: 60, isPlayer: true };
const endOf = (events: RaceEvent[]) => events.find((event): event is ChainEndEvent => event.type === "chain-end");

describe("a style chain", () => {
  test("multiplies everything in it by the number of moves, and banks after a pause", () => {
    const chain = new StyleChain();
    chain.hear([nearMiss]);
    chain.tick(windowSeconds * 0.8, false);
    chain.hear([drift, takedown]);
    expect(chain).toMatchObject({ moves: 3, multiplier: 3, points: points.nearMiss + 700 + points.takedown, score: 0 });
    expect(chain.tick(windowSeconds * 0.9, false)).toEqual([]);
    const score = (points.nearMiss + 700 + points.takedown) * 3;
    expect(endOf(chain.tick(windowSeconds * 0.2, false))).toMatchObject({ isBanked: true, score, boost: boostPerExtraMove * 2 });
    expect(chain).toMatchObject({ moves: 0, points: 0, score, bestChain: 3, bestChainScore: score, takedowns: 1 });
  });

  test("waits while a drift, jump or draft is still going", () => {
    const chain = new StyleChain();
    chain.hear([nearMiss]);
    expect(chain.tick(windowSeconds * 3, true)).toEqual([]);
    expect(chain.moves).toBe(1);
  });

  test("is lost in a wreck or when put back on the course, but earlier scores stay", () => {
    for (const mishap of [wreck, { type: "respawn", racerId: 0, isPlayer: true } as RaceEvent]) {
      const chain = new StyleChain();
      chain.hear([drift]);
      chain.tick(windowSeconds + 1, false);
      chain.hear([nearMiss, nearMiss]);
      expect(endOf(chain.hear([mishap]))).toMatchObject({ isBanked: false, moves: 2, boost: 0 });
      expect(chain).toMatchObject({ score: 700, bestChain: 1, moves: 0 });
      expect(chain.hear([mishap])).toEqual([]);
    }
  });

  test("can be set to bank in a wreck, but not when put back on the course", () => {
    const chain = new StyleChain(true);
    chain.hear([{ type: "ram", count: 1 }, { type: "ram", count: 2 }]);
    expect(endOf(chain.hear([wreck]))).toMatchObject({ isBanked: true, moves: 2, score: points.ram * 4 });
    chain.hear([nearMiss]);
    expect(endOf(chain.hear([{ type: "respawn", racerId: 0, isPlayer: true } as RaceEvent]))).toMatchObject({ isBanked: false });
  });

  test("a pile-up is a move of its own, worth more than a hit", () => {
    const chain = new StyleChain(true);
    chain.hear([{ type: "ram", count: 1, isPileUp: false }]);
    expect(chain.lastMove).toEqual({ move: "ram", points: points.ram });
    chain.hear([{ type: "ram", count: 2, isPileUp: true }]);
    expect(chain.lastMove).toEqual({ move: "pileUp", points: points.pileUp });
    expect(points.pileUp).toBeGreaterThan(points.ram);
  });

  test("banks when the run is stopped, and hears nothing after that", () => {
    const chain = new StyleChain();
    chain.hear([nearMiss]);
    expect(endOf(chain.finish())).toMatchObject({ isBanked: true, score: points.nearMiss });
    expect(chain.hear([nearMiss])).toEqual([]);
    expect(chain.finish()).toEqual([]);
  });

  test("ignores rivals and small bumps", () => {
    const chain = new StyleChain();
    chain.hear([nearMiss]);
    chain.hear([
      { ...wreck, isPlayer: false } as RaceEvent,
      { ...wreck, isWreck: false } as RaceEvent,
      { ...takedown, isByPlayer: false },
      { type: "slingshot", racerId: 2, seconds: 2, isPlayer: false },
      { type: "landing", racerId: 0, airTime: minAirSeconds / 2, isPlayer: true },
      { type: "landing", racerId: 2, airTime: 2, isPlayer: false },
    ]);
    expect(chain).toMatchObject({ moves: 1, takedowns: 0 });
  });

  test("names long jumps, and caps the multiplier and the boost", () => {
    const chain = new StyleChain();
    chain.hear([{ type: "landing", racerId: 0, airTime: bigAirSeconds, isPlayer: true }]);
    expect(chain.lastMove?.move).toBe("bigAir");
    const [move] = chain.hear([{ type: "slingshot", racerId: 0, seconds: 2, isPlayer: true }]);
    expect(move).toEqual({ type: "style-move", move: "slingshot", points: points.slingshot, multiplier: 2 });
    chain.hear(Array.from({ length: mostMultiplier * 2 }, () => nearMiss));
    expect(chain.multiplier).toBe(mostMultiplier);
    expect(endOf(chain.hear([finish]))).toMatchObject({ isBanked: true, boost: mostBoost });
  });

  test("the finish banks the chain, and nothing counts after it", () => {
    const chain = new StyleChain();
    chain.hear([drift, finish, drift]);
    expect(chain).toMatchObject({ score: 700, moves: 0 });
    expect(chain.hear([takedown])).toEqual([]);
    expect(chain.takedowns).toBe(0);
  });
});
