import { beforeAll, describe, expect, test } from "bun:test";
import { planRoute, snapToRoad } from "../../src/course/planner";
import type { Anchor, RaceSetup, Route, SpeedClass } from "../../src/course/types";
import { Race } from "../../src/sim/race";
import type { DriveInput, RaceEvent } from "../../src/sim/types";
import type { City } from "../../src/world/city";
import { loadRussianHill } from "../russian-hill";

const FRAME = 1 / 60;
const CARS = ["comet", "arrow", "sidewinder", "hauler"];
const SPEEDS: SpeedClass[] = ["street", "fast", "extreme"];
let city: City;
let route: Route;

beforeAll(async () => {
  city = await loadRussianHill();
  const at = (x: number, z: number) => snapToRoad(city.network, { x, z }) as Anchor;
  const draft = { isCircuit: false, isOpen: false, usesStops: true, laps: 1, stops: [], closedEdges: new Set<number>() };
  route = planRoute(city.network, { ...draft, start: at(-400, 300), finish: at(400, -400) }).route as Route;
});

function hunt(race: Race, input: DriveInput): DriveInput {
  const { x, z, heading } = race.player.vehicle;
  for (const { vehicle, isWrecked, sinceRespawn } of race.racers.slice(1)) {
    const [dx, dz] = [vehicle.x - x, vehicle.z - z];
    const ahead = dx * Math.sin(heading) - dz * Math.cos(heading);
    const side = dx * Math.cos(heading) + dz * Math.sin(heading);
    if (isWrecked || sinceRespawn < 1.5 || Math.abs(ahead) > 3.5 || Math.abs(side) > 5) continue;
    return { ...input, steer: Math.sign(side) * 0.8, throttle: 1, brake: 0 };
  }
  return input;
}

function raceThrough(setup: Partial<RaceSetup>, drive = (_: Race, input: DriveInput) => input) {
  const race = new Race({ city, route, setup: { traffic: "light", rivals: 3, carId: "comet", speed: "fast", ...setup }, closedEdges: new Set(), playerName: "You" });
  const events: RaceEvent[] = [];
  let boosted = 0;
  while (race.time < 150 && race.racers.some(({ finishTime }) => finishTime === undefined)) {
    events.push(...race.update(FRAME, drive(race, race.demoInput(FRAME))));
    if (race.player.finishTime === undefined && race.player.vehicle.isBoosting) boosted += FRAME;
  }
  return { race, events, boostShare: boosted / (race.player.finishTime ?? race.time) };
}

describe("racing hard", () => {
  test("a driver who goes for rivals takes some down at every speed, and everyone still finishes", () => {
    for (const speed of SPEEDS) {
      const outcomes = CARS.map((carId) => raceThrough({ speed, carId, rivals: 5 }, hunt));
      const takedowns = outcomes.reduce((sum, { race }) => sum + race.style.takedowns, 0);
      expect(takedowns).toBeGreaterThan(1);
      expect(outcomes.flatMap(({ race }) => race.racers).every(({ finishTime }) => finishTime !== undefined)).toBe(true);
      expect(Math.max(...outcomes.map(({ boostShare }) => boostShare))).toBeLessThan(0.35);
    }
  }, 20000);

  test("pushy rivals honk, but don't wreck a clean driver again and again", () => {
    const outcomes = SPEEDS.map((speed) => raceThrough({ speed, rivals: 5 }).events);
    const count = (matches: (event: RaceEvent) => boolean) => outcomes.map((events) => events.filter(matches).length);
    expect(count(({ type }) => type === "horn").some((honks) => honks > 0)).toBe(true);
    expect(Math.max(...count((event) => event.type === "takedown" && event.isOfPlayer))).toBeLessThan(3);
  }, 20000);

  test("a race alone has nobody to take down or follow", () => {
    const { race, events } = raceThrough({ rivals: 0, traffic: "none" });
    expect(race.style.takedowns).toBe(0);
    expect(events.some(({ type }) => type === "slingshot" || type === "horn")).toBe(false);
  });
});
