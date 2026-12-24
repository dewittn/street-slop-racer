import { beforeAll, describe, expect, test } from "bun:test";
import rules from "../../config/scoring.json";
import { planRoute, snapToRoad } from "../../src/course/planner";
import type { Anchor, Route } from "../../src/course/types";
import { CleanRun } from "../../src/sim/clean-run";
import { Race } from "../../src/sim/race";
import type { RaceEvent } from "../../src/sim/types";
import type { City } from "../../src/world/city";
import { flatCity, way } from "../flat-world";

const FRAME = 1 / 60;
const FAST = 40;
const { fullAfterSeconds, boostPerSecond, minSpeed } = rules.cleanRun;
const scrape = (isPlayer: boolean): RaceEvent => ({ type: "scrape", racerId: 0, at: { x: 0, y: 0, z: 0 }, isPlayer });

function driveFor(run: CleanRun, seconds: number, speed = FAST): number {
  let earned = 0;
  for (let time = 0; time < seconds; time += FRAME) earned += run.earn(speed, FRAME);
  return earned;
}

describe("a clean run", () => {
  test("fills boost faster the longer it lasts", () => {
    const run = new CleanRun();
    const early = driveFor(run, 1);
    expect(early).toBeCloseTo(boostPerSecond.first, 2);
    driveFor(run, fullAfterSeconds);
    expect(run.share).toBe(1);
    expect(driveFor(run, 1)).toBeCloseTo(boostPerSecond.full, 2);
  });

  test("starts again when you touch something, but not when a rival does", () => {
    const run = new CleanRun();
    driveFor(run, fullAfterSeconds + 1);
    run.hear([scrape(false)]);
    expect(run.share).toBe(1);
    run.hear([scrape(true)]);
    expect(run.share).toBe(0);
  });

  test("waits while you're slow", () => {
    const run = new CleanRun();
    driveFor(run, 5);
    const { share } = run;
    expect(driveFor(run, 5, minSpeed - 1)).toBe(0);
    expect(run.share).toBe(share);
  });
});

describe("on a long straight without traffic", () => {
  let city: City;
  let route: Route;

  beforeAll(() => {
    const points = Array.from({ length: 21 }, (_, i) => ({ x: -490 + i * 49, z: 0, node: i + 1 }));
    city = flatCity([way(1, { highway: "primary", name: "Long Road" }, points), way(2, { highway: "residential", name: "End" }, [points[20], { x: 490, z: 300, node: 40 }])], []);
    const at = (x: number) => snapToRoad(city.network, { x, z: 0 }) as Anchor;
    const draft = { isCircuit: false, isOpen: false, usesStops: true, laps: 1, stops: [], closedEdges: new Set<number>() };
    route = planRoute(city.network, { ...draft, start: at(-470), finish: at(470) }).route as Route;
  });

  function drive(raced: Route) {
    const race = new Race({ city, route: raced, setup: { traffic: "none", rivals: 0, carId: "comet", speed: "street" }, closedEdges: new Set(), playerName: "You" });
    const pieces: number[] = [];
    const charges: number[] = [];
    while (race.phase !== "finished" && race.time < 20) {
      const before = race.player.vehicle.boostCharge;
      const events = race.update(FRAME, { ...race.demoInput(FRAME), boost: false });
      charges.push(race.player.vehicle.boostCharge);
      const hasRoom = before + rules.checkpointBoost < 1;
      if (hasRoom && events.some(({ type }) => type === "gate")) pieces.push(race.player.vehicle.boostCharge - before);
    }
    return { race, pieces, charges };
  }

  test("the meter fills, and every checkpoint adds a piece", () => {
    const { race, pieces, charges } = drive(route);
    expect(charges[charges.length - 1]).toBeGreaterThan(charges[0] + 0.5);
    expect(pieces.length).toBeGreaterThan(1);
    for (const piece of pieces) expect(piece).toBeGreaterThanOrEqual(rules.checkpointBoost - 1e-6);
    expect(race.cleanRun).toBe(1);
  });

  test("a derby only pays for hitting cars", () => {
    const { race, charges } = drive({ ...route, isDerby: true, gates: [route.gates[0], route.gates[route.gates.length - 1]] });
    expect(race.cleanRun).toBe(0);
    expect(charges[600]).toBe(charges[0]);
  });
});
