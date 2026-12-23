import { expect, test } from "bun:test";
import { Trip } from "../../src/navigation/trip";
import { RaceTape, TapeDeck } from "../../src/replay/race-tape";
import type { Race } from "../../src/sim/race";
import { NO_INPUT } from "../../src/sim/vehicle";
import { collectMarks } from "../../src/ui/big-map/map-marks";
import { MapView } from "../../src/ui/big-map/map-view";
import { FRAME, hillCourse } from "../hill-race";
import { loadRussianHill } from "../russian-hill";

const FRAMES = 1500;
const LOOK_EVERY = 100;

function stateOf({ worldTime, racers, traffic }: Race): string {
  return JSON.stringify([worldTime, racers.map(({ vehicle, travelled, place }) => [vehicle, travelled, place]), traffic.map(({ x, y, z, heading, speed }) => [x, y, z, heading, speed])]);
}

test("a race in which the map was used replays exactly", async () => {
  const city = await loadRussianHill();
  const { route, makeRace } = hillCourse(city, true);
  const setup = { traffic: "heavy", rivals: 3, carId: "patrol" } as const;
  const race = makeRace(setup);
  const trip = new Trip(city, route, new Set());
  const view = new MapView(city.half);
  const tape = new RaceTape(true);
  let waysFound = 0;
  for (let i = 0; i < FRAMES; i++) {
    tape.drive(race, FRAME, NO_INPUT);
    trip.follow(race.player, FRAME);
    if (i % LOOK_EVERY > 0) continue;
    trip.plan(race.player);
    collectMarks({ route, race }, view);
    waysFound += Number(trip.way !== undefined);
  }
  expect(waysFound).toBeGreaterThan(5);
  const again = makeRace(setup);
  const deck = new TapeDeck(tape, again);
  while (deck.step());
  expect(stateOf(again)).toBe(stateOf(race));
  expect(race.player.travelled).toBeGreaterThan(100);
});
