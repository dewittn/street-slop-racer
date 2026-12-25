import { beforeAll, describe, expect, test } from "bun:test";
import duels from "../../config/duels.json";
import { planRoute, snapToRoad } from "../../src/course/planner";
import type { Anchor, RaceSetup, Route } from "../../src/course/types";
import { segmentsCross } from "../../src/geo/polyline";
import { Race } from "../../src/sim/race";
import { TakedownWatch, type Fighter } from "../../src/sim/takedowns";
import type { RaceEvent, TakedownEvent } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import type { City } from "../../src/world/city";
import { loneSedan } from "../hill-race";
import { loadHillWithEmptyKerbs } from "../russian-hill";

const { creditSeconds, knockSpeed, knockedFor, touchSpeed, safeSeconds, freshSeconds } = duels.takedown;
const player: Fighter = { id: 0, name: "You", isPlayer: true, sinceRespawn: Infinity };
const rival: Fighter = { id: 1, name: "Dot", isPlayer: false, sinceRespawn: Infinity };
const other: Fighter = { id: 2, name: "Ozzie", isPlayer: false, sinceRespawn: Infinity };

describe("who gets the credit", () => {
  test("a rival that wrecks soon after your hit is yours, once", () => {
    const watch = new TakedownWatch();
    watch.touch(player, rival, touchSpeed);
    watch.tick(creditSeconds * 0.9);
    expect(watch.claim(rival)).toMatchObject({ isByPlayer: true, victim: "Dot", victimId: 1 });
    expect(watch.claim(rival)).toBeUndefined();
  });

  test("not after too long, not for a brush, and not between rivals", () => {
    const watch = new TakedownWatch();
    watch.touch(player, rival, 20);
    watch.tick(creditSeconds + 0.1);
    expect(watch.claim(rival)).toBeUndefined();
    watch.touch(player, rival, touchSpeed * 0.9);
    expect(watch.claim(rival)).toBeUndefined();
    watch.touch(other, rival, 20);
    expect(watch.claim(rival)).toBeUndefined();
  });

  test("a rival that rams you gets credit for your wreck, and you for theirs", () => {
    const watch = new TakedownWatch();
    watch.touch(rival, player, 8);
    expect(watch.claim(player)).toMatchObject({ isOfPlayer: true, by: "Dot" });
    expect(watch.claim(rival)).toMatchObject({ isByPlayer: true });
  });

  test("your own ram never counts as being taken down", () => {
    const watch = new TakedownWatch();
    watch.touch(player, rival, 12);
    expect(watch.claim(player)).toBeUndefined();
  });

  test("only a solid hit leaves a rival easy to wreck, and only for a moment", () => {
    const watch = new TakedownWatch();
    watch.touch(player, rival, knockSpeed * 0.8);
    expect(watch.isKnocked(rival)).toBe(false);
    watch.touch(player, rival, knockSpeed);
    watch.touch(player, rival, touchSpeed);
    expect(watch.isKnocked(rival)).toBe(true);
    expect(watch.isKnocked({ ...rival, sinceRespawn: freshSeconds / 2 })).toBe(false);
    watch.tick(knockedFor + 0.1);
    expect(watch.isKnocked(rival)).toBe(false);
  });

  test("the player is never easier to wreck, and is safe right after a takedown", () => {
    const watch = new TakedownWatch();
    watch.touch(rival, player, 20);
    expect(watch.isKnocked(player)).toBe(false);
    watch.touch(player, rival, 20);
    watch.claim(rival);
    expect(watch.isSafe(player)).toBe(true);
    watch.tick(safeSeconds + 0.1);
    expect(watch.isSafe(player)).toBe(false);
  });
});

describe("a sideswipe during a race", () => {
  const FRAME = 1 / 60;
  const WALL_WITHIN_M = 10;
  let city: City;
  let route: Route;

  beforeAll(async () => {
    city = await loadHillWithEmptyKerbs();
    const at = (x: number, z: number) => snapToRoad(city.network, { x, z }) as Anchor;
    const draft = { isCircuit: false, isOpen: false, usesStops: true, laps: 1, stops: [], closedEdges: new Set<number>() };
    route = planRoute(city.network, { ...draft, start: at(-400, 300), finish: at(400, -400) }).route as Route;
  });

  const isNearWall = (from: { x: number; y: number; z: number }, right: { x: number; z: number }) => {
    const reach = { x: from.x + right.x * WALL_WITHIN_M, z: from.z + right.z * WALL_WITHIN_M };
    let isNear = false;
    city.walls.forEachNear(from.x + (right.x * WALL_WITHIN_M) / 2, from.z + (right.z * WALL_WITHIN_M) / 2, WALL_WITHIN_M / 2, (wall) => {
      if (wall.minY < from.y + 1 && wall.maxY > from.y + 1) isNear ||= segmentsCross(from, reach, wall.a, wall.b) !== undefined;
    });
    return isNear;
  };

  function sideswipe(setup: Partial<RaceSetup>, when: number, side: number, closing: number, canWreck = true): RaceEvent[] | undefined {
    const race = new Race({ city, route, setup: { traffic: "none", rivals: 1, carId: "comet", speed: "fast", ...setup }, closedEdges: new Set(), playerName: "You" });
    race.canWreck = canWreck;
    while (race.time < when) race.update(FRAME, { ...NO_INPUT, brake: 1 });
    const { vehicle } = race.racers[1];
    const right = { x: Math.cos(vehicle.heading) * side, z: Math.sin(vehicle.heading) * side };
    if (race.racers[1].car.speed < 20 || !isNearWall(vehicle, right)) return undefined;
    Object.assign(race.player.vehicle, {
      ...vehicle,
      x: vehicle.x - right.x * 1.95,
      z: vehicle.z - right.z * 1.95,
      vx: vehicle.vx + right.x * closing,
      vz: vehicle.vz + right.z * closing,
    });
    const events: RaceEvent[] = [];
    for (let t = 0; t < 2; t += FRAME) events.push(...race.update(FRAME, { ...NO_INPUT, throttle: 0.6 }));
    return events;
  }

  function firstSideswipe(isWanted: (events: RaceEvent[]) => boolean): RaceEvent[] {
    for (let when = 4; when < 24; when += 0.45) {
      for (const side of [1, -1]) {
        const events = sideswipe({}, when, side, 12);
        if (events && isWanted(events)) return events;
      }
    }
    throw new Error("no takedown happened");
  }

  function takedownShare(closing: number, setup: Partial<RaceSetup> = {}, canWreck = true): number {
    const outcomes: boolean[] = [];
    for (let when = 4; when < 24; when += 0.45) {
      for (const side of [1, -1]) {
        const events = sideswipe(setup, when, side, closing, canWreck);
        if (events) outcomes.push(events.some((event) => event.type === "takedown" && event.isByPlayer));
      }
    }
    expect(outcomes.length).toBeGreaterThan(8);
    return outcomes.filter(Boolean).length / outcomes.length;
  }

  test("usually takes the rival down next to a wall, while a light touch doesn't", () => {
    expect(takedownShare(10)).toBeGreaterThan(0.6);
    expect(takedownShare(3)).toBeLessThan(0.1);
  });

  test("still works when walls only bounce the player's car", () => expect(takedownShare(10, {}, false)).toBeGreaterThan(0.5));

  test("wrecks a rival that is knocked into traffic, but not one that drives into it by itself", () => {
    const intoTraffic = (isKnocked: boolean) => {
      const setup: RaceSetup = { traffic: "heavy", rivals: 1, carId: "comet", speed: "fast" };
      const race = new Race({ city, route, setup, closedEdges: new Set(), playerName: "You" });
      while (race.time < 3) race.update(FRAME, { ...NO_INPUT, brake: 1 });
      const target = loneSedan(race);
      const [sin, cos] = [Math.sin(target.heading), Math.cos(target.heading)];
      const behind = (metres: number, right: number, speed: number, sideways: number) => ({
        x: target.x - sin * metres + cos * right,
        z: target.z + cos * metres + sin * right,
        y: target.y,
        heading: target.heading,
        vx: sin * speed + cos * sideways,
        vz: -cos * speed + sin * sideways,
      });
      Object.assign(race.racers[1].vehicle, behind(7, 0, 45, 0));
      if (isKnocked) Object.assign(race.player.vehicle, behind(7, -1.92, 45, 9));
      const events: RaceEvent[] = [];
      for (let t = 0; t < 0.4; t += FRAME) events.push(...race.update(FRAME, NO_INPUT));
      expect(events.some((event) => event.type === "traffic-hit" && event.racerId === 1)).toBe(true);
      return events.some((event) => event.type === "takedown" && event.isByPlayer);
    };
    expect(intoTraffic(true)).toBe(true);
    expect(intoTraffic(false)).toBe(false);
  });

  test("refills boost, and the wreck comes before the credit", () => {
    const isCredit = ({ type }: RaceEvent) => type === "takedown";
    const events = firstSideswipe((found) => found.some(isCredit));
    const credit = events.findIndex(isCredit);
    expect(events[credit] as TakedownEvent).toMatchObject({ byId: 0, victimId: 1, victim: "Marlowe" });
    expect(events.findIndex((event) => event.type === "crash" && event.isWreck && event.racerId === 1)).toBeLessThan(credit);
  });
});
