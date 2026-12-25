import { beforeAll, describe, expect, test } from "bun:test";
import { requestDerby } from "../../src/course/derby";
import type { RaceSetup } from "../../src/course/types";
import { createRandom } from "../../src/geo/random";
import { RaceTape, TapeDeck } from "../../src/replay/race-tape";
import { Race } from "../../src/sim/race";
import type { DriveInput, RaceEvent } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import type { City } from "../../src/world/city";
import { hillCourse } from "../hill-race";
import { loadRussianHill } from "../russian-hill";

let city: City;

beforeAll(async () => {
  city = await loadRussianHill();
});

function snapshot(race: Race): string {
  const racers = race.racers.map(({ vehicle, travelled, place, finishTime, isWrecked }) => ({ ...vehicle, travelled, place, finishTime, isWrecked }));
  const traffic = race.traffic.map(({ id, x, y, z, heading, pitch, roll, speed, isWrecked }) => [id, x, y, z, heading, pitch, roll, speed, isWrecked]);
  return JSON.stringify([race.worldTime, racers, traffic, [...race.brokenProps]]);
}

function clumsyDriver(race: Race): () => DriveInput {
  const random = createRandom(11);
  let wobble = 0;
  return () => {
    wobble += (random() - 0.5) * 0.35;
    wobble *= 0.96;
    const input = race.demoInput(0);
    return { ...input, throttle: 1, steer: input.steer + wobble, eBrake: random() < 0.02, boost: random() < 0.5, horn: random() < 0.3 };
  };
}

function unevenFrame(random: () => number): number {
  if (random() < 0.01) return 0.1;
  return random() < 0.1 ? 0.004 : 1 / 60 + (random() - 0.5) * 0.004;
}

function expectSameRace(tape: RaceTape, original: Race, again: Race, events: RaceEvent[]): void {
  const deck = new TapeDeck(tape, again);
  const replayed: RaceEvent[] = [];
  for (let news = deck.step(); news; news = deck.step()) replayed.push(...news);
  expect(snapshot(again)).toBe(snapshot(original));
  expect(replayed).toEqual(events);
}

const setups: [string, boolean, Partial<RaceSetup>][] = [
  ["the marked route through heavy traffic", false, { traffic: "heavy", rivals: 5, speed: "extreme" }],
  ["an open race through light traffic", true, { traffic: "light", rivals: 3, speed: "fast" }],
  ["a train horn in heavy traffic", false, { traffic: "heavy", rivals: 1, speed: "fast", horn: "train" }],
  ["a siren in heavy traffic", true, { traffic: "heavy", rivals: 2, speed: "fast", carId: "patrol" }],
];

describe("re-running a race from its recorded inputs", () => {
  test.each(setups)("gives exactly the same race on %s", (_, isOpen, setup) => {
    const { makeRace } = hillCourse(city, isOpen);
    const [race, helper] = [makeRace(setup), makeRace(setup)];
    const tape = new RaceTape();
    const random = createRandom(5);
    const steer = clumsyDriver(helper);
    const events: RaceEvent[] = [];
    for (let i = 0; i < 2400; i++) {
      if (i === 900) tape.respawn(race);
      race.canWreck = i < 1500;
      race.bouncesOffCars = i % 800 < 400;
      race.takesDamage = i > 600;
      events.push(...tape.drive(race, unevenFrame(random), race.phase === "countdown" ? NO_INPUT : steer()));
      Object.assign(helper.player.vehicle, race.player.vehicle);
    }
    expect(events.some(({ type }) => type === "crash")).toBe(true);
    expect(events.filter(({ type }) => type === "respawn").length).toBeGreaterThan(0);
    expectSameRace(tape, race, makeRace(setup), events);
  });

  test("gives exactly the same race when the autopilot drove, finish included", () => {
    const { makeRace } = hillCourse(city, false);
    const setup: Partial<RaceSetup> = { traffic: "heavy", rivals: 3, speed: "extreme" };
    const race = makeRace(setup);
    const tape = new RaceTape(true);
    const events: RaceEvent[] = [];
    while (race.phase !== "finished") events.push(...tape.drive(race, 1 / 60, NO_INPUT));
    for (let i = 0; i < 120; i++) events.push(...tape.drive(race, 1 / 60, NO_INPUT));
    expect(events.some(({ type }) => type === "finish")).toBe(true);
    expectSameRace(tape, race, makeRace(setup), events);
  });
});

describe("the tape", () => {
  test("replays a Demolition Derby with the same hits and boost", () => {
    const { route, setup } = requestDerby({ area: city.area, network: city.network, setup: { traffic: "heavy", speed: "extreme", rivals: 0, carId: "hauler" }, closedEdges: new Set() })!;
    const makeDerby = () => new Race({ city, route, setup, closedEdges: new Set(), playerName: "You" });
    const race = makeDerby();
    const tape = new RaceTape();
    const events: RaceEvent[] = [];
    for (let i = 0; i < 2400; i++) {
      race.bouncesOffCars = i < 1200;
      race.takesDamage = i > 300;
      events.push(...tape.drive(race, 1 / 60, { ...race.demoInput(0), throttle: 1, boost: true, brake: 0 }));
    }
    tape.stop(race);
    for (let i = 0; i < 30; i++) events.push(...tape.drive(race, 1 / 60, NO_INPUT));
    expect(events.filter(({ type }) => type === "ram").length).toBeGreaterThan(0);
    expect(events.filter(({ type }) => type === "damage").length).toBeGreaterThan(0);
    expectSameRace(tape, race, makeDerby(), events);
  });

  test("stops the player at the same moment when a Street Rush clock runs out", () => {
    const { makeRace } = hillCourse(city, true);
    const setup: Partial<RaceSetup> = { traffic: "light", speed: "fast" };
    const race = makeRace(setup);
    const tape = new RaceTape(true);
    const events: RaceEvent[] = [];
    while (race.time < 9) events.push(...tape.drive(race, 1 / 60, NO_INPUT));
    tape.stop(race);
    tape.stop(race);
    for (let i = 0; i < 180; i++) events.push(...tape.drive(race, 1 / 60, NO_INPUT));
    expect(race.phase).toBe("finished");
    const again = makeRace(setup);
    expectSameRace(tape, race, again, events);
    expect(again.player.finishTime).toBe(race.player.finishTime);
  });

  test("stops a few seconds after the finish, however long the results stay up", () => {
    const { makeRace } = hillCourse(city, false);
    const race = makeRace({ speed: "extreme" });
    const tape = new RaceTape(true);
    while (race.phase !== "finished") tape.drive(race, 1 / 60, NO_INPUT);
    const atFinish = tape.seconds;
    for (let i = 0; i < 1200; i++) tape.drive(race, 1 / 60, NO_INPUT);
    expect(tape.seconds - atFinish).toBeGreaterThan(3);
    expect(tape.seconds - atFinish).toBeLessThan(4);
    expect(tape.isCutShort).toBe(false);
  });

  test("gives up on a race that never ends", () => {
    const tape = new RaceTape();
    const idle = { worldTime: 0, phase: "racing", canWreck: true, bouncesOffCars: true, update: (dt: number) => ((idle.worldTime += dt), []) };
    for (let i = 0; i < 20000; i++) tape.drive(idle as unknown as Race, 0.1, NO_INPUT);
    expect(tape.isCutShort).toBe(true);
    expect(tape.seconds).toBeLessThan(1801);
  });
});
