import { beforeAll, expect, test } from "bun:test";
import { packRacer, packTraffic, unpackRacer, unpackTraffic } from "../../src/online/rows";
import type { Race } from "../../src/sim/race";
import { NO_INPUT } from "../../src/sim/vehicle";
import { FRAME, hillCourse } from "../hill-race";
import { loadRussianHill } from "../russian-hill";

let race: Race;

beforeAll(async () => {
  race = hillCourse(await loadRussianHill(), false).makeRace({ rivals: 2, traffic: "light" });
  while (race.time < 3) race.update(FRAME, { ...NO_INPUT, throttle: 1, horn: true });
});

const overTheWire = <T>(row: T): T => JSON.parse(JSON.stringify(row)) as T;

test("a racer arrives as it was sent, to the millimetre", () => {
  const { player } = race;
  const { vehicle, ...news } = unpackRacer(overTheWire(packRacer(player)));
  expect(vehicle.x).toBeCloseTo(player.vehicle.x, 2);
  expect(vehicle.heading).toBeCloseTo(player.vehicle.heading, 2);
  expect(vehicle).toMatchObject({ isSounding: true, isGrounded: player.vehicle.isGrounded, isDrifting: player.vehicle.isDrifting });
  expect(news).toMatchObject({ place: player.place, lap: player.lap, nextGate: player.nextGate, isWrecked: false, finishTime: undefined });
});

test("wrecks and finish times survive too", () => {
  const wrecked = { ...race.racers[1], vehicle: race.racers[1].vehicle, isWrecked: true, isTumbling: true, finishTime: 61.234 };
  expect(unpackRacer(overTheWire(packRacer(wrecked as never)))).toMatchObject({ isWrecked: true, isTumbling: true, finishTime: 61.234 });
});

test("traffic keeps its kind, colour and lights", () => {
  for (const car of race.traffic) {
    const { id, kind, paint, isBraking, isWrecked } = car;
    const seen = unpackTraffic(overTheWire(packTraffic(car)));
    expect(seen).toMatchObject({ id, kind, paint, isBraking, isWrecked });
    expect(Math.hypot(seen.x - car.x, seen.z - car.z)).toBeLessThan(0.01);
  }
});

test("numbers that can't be sent are kept within reach", () => {
  const lost = { ...race.player, vehicle: race.player.vehicle, distanceLeft: Infinity };
  expect(Number.isFinite(unpackRacer(overTheWire(packRacer(lost as never))).distanceLeft)).toBe(true);
});
