import { describe, expect, test } from "bun:test";
import { News } from "../../src/sim/news";
import type { RaceEvent } from "../../src/sim/types";

const ANA = 0;
const BEN = 1;
const takedown = { type: "takedown", byId: ANA, victimId: BEN, isByPlayer: true, isOfPlayer: true } as unknown as RaceEvent;

describe("who hears what", () => {
  test("a near miss is only news for the driver it happened to", () => {
    const news = new News();
    news.tell({ type: "near-miss", count: 1 }, ANA);
    expect(news.readFor(ANA)).toHaveLength(1);
    expect(news.readFor(BEN)).toEqual([]);
  });

  test("everyone hears of a landing, but only one of them is the player", () => {
    const news = new News();
    news.tell({ type: "landing", racerId: BEN, airTime: 1, isPlayer: true });
    expect(news.readFor(ANA)).toMatchObject([{ isPlayer: false }]);
    expect(news.readFor(BEN)).toMatchObject([{ isPlayer: true }]);
  });

  test("a takedown is told from both sides", () => {
    const news = new News();
    news.tell(takedown);
    expect(news.readFor(ANA)).toMatchObject([{ isByPlayer: true, isOfPlayer: false }]);
    expect(news.readFor(BEN)).toMatchObject([{ isByPlayer: false, isOfPlayer: true }]);
  });

  test("the latest news leaves out what was already heard", () => {
    const news = new News();
    news.tell({ type: "go" });
    news.markHeard();
    expect(news.latestFor(ANA)).toEqual([]);
    expect(news.readFor(ANA)).toHaveLength(1);
    news.clear();
    news.tell({ type: "go" });
    expect(news.latestFor(ANA)).toHaveLength(1);
  });
});
