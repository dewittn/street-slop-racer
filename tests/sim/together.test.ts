import { beforeAll, describe, expect, test } from "bun:test";
import settings from "../../config/online.json";
import physics from "../../config/physics.json";
import { requestDerby } from "../../src/course/derby";
import { requestFreeDrive } from "../../src/course/free-drive";
import { GRID_DEPTH_M } from "../../src/course/planner";
import type { Race } from "../../src/sim/race";
import type { DriveInput } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import type { City } from "../../src/world/city";
import type { RoadEdge } from "../../src/world/road-network";
import { gameOn, streetsOf } from "../hill-race";
import { loadRussianHill } from "../russian-hill";

const ANA = 0;
const BEN = 1;
const CAR_LENGTH_M = 4;
const guest = (name: string) => ({ name, carId: "comet" });
let city: City;

beforeAll(async () => {
  city = await loadRussianHill();
});

function drive(people: number): Race {
  const guests = Array.from({ length: people - 1 }, (_, i) => guest(`Guest ${i}`));
  return gameOn(city, requestFreeDrive(streetsOf(city), GRID_DEPTH_M)!).makeRace({}, guests);
}

function derby(): Race {
  const race = gameOn(city, requestDerby(streetsOf(city, "light"), GRID_DEPTH_M)!).makeRace({}, [guest("Ben")]);
  while (race.phase === "countdown") race.step([NO_INPUT, NO_INPUT]);
  return race;
}

function run(race: Race, seconds: number, inputs: readonly (DriveInput | undefined)[]): void {
  for (let step = 0; step < seconds / physics.stepSeconds; step++) race.step(inputs);
}

describe("several people without a course", () => {
  test("a full grid stands on the street, nobody inside anybody else", () => {
    const { racers } = drive(settings.mostPlayers);
    racers.forEach(({ vehicle }, i) => {
      for (const other of racers.slice(i + 1)) expect(Math.hypot(vehicle.x - other.vehicle.x, vehicle.z - other.vehicle.z)).toBeGreaterThan(CAR_LENGTH_M / 2);
    });
    expect(new Set(racers.map(({ vehicle }) => vehicle.heading.toFixed(1))).size).toBe(1);
  });

  test("a free drive starts at once and only ends for the one who stops", () => {
    const race = drive(2);
    expect(race.phase).toBe("racing");
    run(race, 1, [{ ...NO_INPUT, throttle: 1 }, NO_INPUT]);
    race.stopPlayer(BEN);
    expect(race.phase).toBe("racing");
    expect(race.racers.map(({ finishTime }) => finishTime !== undefined)).toEqual([false, true]);
    run(race, 1, [{ ...NO_INPUT, throttle: 1 }, { ...NO_INPUT, throttle: 1 }]);
    expect(race.racers[ANA].car.speed).toBeGreaterThan(8);
    expect(race.racers[BEN].car.speed).toBeLessThan(2);
  });

  test("a derby is over when the last person's clock is", () => {
    const race = derby();
    race.stopPlayer(ANA);
    expect(race.phase).toBe("racing");
    race.stopPlayer(BEN);
    expect(race.phase).toBe("finished");
  });

  test("the higher score is ahead, and the same score shares a place", () => {
    const race = derby();
    race.rankRacers();
    expect(race.racers.map(({ place }) => place)).toEqual([1, 1]);
    race.racers[BEN].score = 4;
    race.rankRacers();
    expect(race.racers.map(({ place }) => place)).toEqual([2, 1]);
  });
});

describe("who hit whom, on a street that runs another way than the start", () => {
  function sideswipe(isBenPushing: boolean): Race {
    const race = drive(2);
    const [ana, ben] = race.racers;
    const start = ana.route.line.at(ana.route.startS);
    const slant = ({ line }: RoadEdge) => {
      const { dirX, dirZ } = line.at(line.length / 2);
      return dirX * start.dirX + dirZ * start.dirZ;
    };
    const street = city.network.edges.find((edge) => edge.line.length > 90 && slant(edge) > 0.4 && slant(edge) < 0.9)!;
    const { x, z, dirX, dirZ } = street.line.at(street.line.length / 2);
    const place = (side: number, across: number) => ({
      x: x - dirZ * side, z: z + dirX * side, y: city.ground.terrain.at(x, z), heading: Math.atan2(dirX, -dirZ), isGrounded: true,
      vx: dirX * 25 - dirZ * across, vz: dirZ * 25 + dirX * across, vy: 0,
    });
    const push = 6;
    Object.assign(ana.vehicle, place(-1, isBenPushing ? 0 : push));
    Object.assign(ben.vehicle, place(1, isBenPushing ? -push : 0));
    ana.vehicle.boostCharge = ben.vehicle.boostCharge = 1;
    const boost = { ...NO_INPUT, throttle: 1, boost: true };
    run(race, 0.25, [boost, boost]);
    return race;
  }

  test.each([[false, ANA], [true, BEN]])("the one who steers into the other gets the credit (Ben pushing: %p)", (isBenPushing, winner) => {
    const takedowns = sideswipe(isBenPushing).news.readFor(ANA).filter((event) => event.type === "takedown");
    expect(takedowns.map(({ byId }) => byId)).toEqual([winner]);
  });
});
