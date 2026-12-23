import { beforeAll, describe, expect, test } from "bun:test";
import { BestRun } from "../../src/app/best-run";
import { planFreeDrive } from "../../src/course/free-drive";
import { snapToRoad } from "../../src/course/planner";
import type { Anchor, Route } from "../../src/course/types";
import { RaceTape } from "../../src/replay/race-tape";
import { Race } from "../../src/sim/race";
import type { DriveInput, RaceEvent } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import type { City } from "../../src/world/city";
import type { OsmWay } from "../../src/world/osm";
import { crossroads, flatCity } from "../flat-world";
import { loadRussianHill } from "../russian-hill";

const FRAME = 1 / 60;
const FULL_GAS: DriveInput = { ...NO_INPUT, throttle: 1 };
let hill: City;
const flat = flatCity(crossroads().elements as OsmWay[], []);

beforeAll(async () => {
  hill = await loadRussianHill();
});

function planIn(city: City, start?: Anchor, closedEdges = new Set<number>()): Route {
  const { route, problem } = planFreeDrive(city.network, { start, closedEdges });
  if (!route) throw new Error(problem);
  return route;
}

function driveIn(city: City, { start, closedEdges = new Set<number>() }: { start?: Anchor; closedEdges?: Set<number> } = {}): Race {
  const setup = { traffic: "light", rivals: 3, carId: "comet", speed: "street" } as const;
  return new Race({ city, route: planIn(city, start, closedEdges), setup, closedEdges, playerName: "You" });
}

function run(race: Race, seconds: number, input = NO_INPUT): RaceEvent[] {
  return Array.from({ length: Math.round(seconds / FRAME) }, () => race.update(FRAME, input)).flat();
}

function put(race: Race, at: { x: number; z: number; heading: number }): void {
  Object.assign(race.player.vehicle, { ...at, y: 0, vx: 0, vz: 0, vy: 0, yawRate: 0, isGrounded: true });
  run(race, 0.1);
}

const headingAfterRespawn = (race: Race) => {
  race.respawnPlayer();
  const { x, z, heading } = race.player.vehicle;
  return { x, z, facing: { x: Math.sin(heading), z: -Math.cos(heading) } };
};

describe("a free drive", () => {
  test("begins at once, without a countdown, rivals or a clock to beat", () => {
    const race = driveIn(hill);
    expect(race.phase).toBe("racing");
    expect(race.racers).toHaveLength(1);
    const events = run(race, 5, FULL_GAS);
    expect(race.player.vehicle.forwardSpeed).toBeGreaterThan(5);
    const courseNews = ["count", "go", "gate", "lap", "finish", "course-alert"];
    expect(events.filter(({ type }) => courseNews.includes(type))).toEqual([]);
  });

  test("never ends, whichever way the car goes", () => {
    const race = driveIn(flat);
    for (const [x, z] of [[250, 0], [-250, 0], [0, -250], [0, 250]]) {
      put(race, { x, z, heading: 0 });
      run(race, 2, FULL_GAS);
    }
    expect(race.phase).toBe("racing");
    expect(race.player.finishTime).toBeUndefined();
    expect(race.player).toMatchObject({ isGoingWrongWay: false, courseAlert: undefined });
  });

  test("the same input always gives the same drive", () => {
    const [one, two] = [driveIn(hill), driveIn(hill)];
    for (const race of [one, two]) run(race, 10, { ...FULL_GAS, steer: 0.2 });
    expect(one.player.vehicle).toEqual(two.player.vehicle);
  });

  test("the autopilot can drive it", () => {
    const race = driveIn(hill);
    for (let i = 0; i < 20 / FRAME; i++) race.update(FRAME, race.demoInput(FRAME));
    expect(race.phase).toBe("racing");
  });
});

describe("respawning in a free drive", () => {
  test("uses the nearest street, not the one the drive began on", () => {
    const race = driveIn(flat);
    put(race, { x: 200, z: 12, heading: Math.PI / 2 });
    const { x, z, facing } = headingAfterRespawn(race);
    expect(x).toBeCloseTo(200, 0);
    expect(z).toBeCloseTo(0);
    expect(facing.x).toBeCloseTo(1);
  });

  test("faces along the street, the way the car was going", () => {
    const race = driveIn(flat);
    put(race, { x: 200, z: 0, heading: -Math.PI / 2 - 0.1 });
    run(race, 1, FULL_GAS);
    expect(headingAfterRespawn(race).facing.x).toBeCloseTo(-1);
  });

  test("a spin doesn't turn the car round", () => {
    const race = driveIn(flat);
    put(race, { x: 100, z: 0, heading: Math.PI / 2 });
    Object.assign(race.player.vehicle, { vx: 10 });
    run(race, 0.5, FULL_GAS);
    Object.assign(race.player.vehicle, { heading: -Math.PI / 2, vx: 0, vz: 0 });
    run(race, 0.1);
    expect(headingAfterRespawn(race).facing.x).toBeCloseTo(1);
  });

  test("turns the car round where the street ends", () => {
    const race = driveIn(flat);
    put(race, { x: 295, z: 0, heading: Math.PI / 2 });
    expect(headingAfterRespawn(race).facing.x).toBeCloseTo(-1);
  });

  test("skips closed streets", () => {
    const west = flat.network.edges.filter(({ name }) => name === "West Street").map(({ id }) => id);
    const race = driveIn(flat, { closedEdges: new Set(west) });
    put(race, { x: 30, z: 4, heading: Math.PI / 2 });
    expect(headingAfterRespawn(race).x).toBeCloseTo(0);
  });

  test("a start marker decides where the drive begins", () => {
    const start = snapToRoad(flat.network, { x: -150, z: 0 }) as Anchor;
    const { x, z } = driveIn(flat, { start }).player.vehicle;
    expect(Math.hypot(x + 150, z)).toBeLessThan(10);
  });
});

test("nothing is kept for a replay or a ghost, however long the drive", () => {
  const race = driveIn(flat);
  const tape = new RaceTape(false, 0);
  const bestRun = new BestRun(undefined, planIn(flat));
  for (let i = 0; i < 30 / FRAME; i++) bestRun.update(race, tape.drive(race, FRAME, FULL_GAS), true);
  expect(tape.isCutShort).toBe(true);
  expect(tape.length).toBeLessThan(5);
  expect(bestRun.record(race)).toBeUndefined();
});
