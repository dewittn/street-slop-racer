import { beforeAll, describe, expect, test } from "bun:test";
import physics from "../../config/physics.json";
import type { Race } from "../../src/sim/race";
import type { DriveInput, RaceEvent, VehicleState } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import { hillCourse, type HillCourse } from "../hill-race";
import { loadRussianHill } from "../russian-hill";

const ANA = 0;
const BEN = 1;
const TOUCHING_M = 1.95;
const GO: DriveInput = { ...NO_INPUT, throttle: 1 };
let course: HillCourse;

beforeAll(async () => {
  course = hillCourse(await loadRussianHill(), false);
});

const raceForTwo = (rivals = 1) => course.makeRace({ rivals, speed: "fast" }, [{ name: "Ben", carId: "arrow", paint: "#1c7ed6" }]);

function run(race: Race, seconds: number, inputs: readonly (DriveInput | undefined)[]): void {
  for (let step = 0; step < seconds / physics.stepSeconds; step++) race.step(inputs);
}

function toTheStart(race: Race): void {
  while (race.phase === "countdown") race.step([NO_INPUT, NO_INPUT]);
}

describe("a race with two people", () => {
  test("lines both up behind the rivals, each in their own car", () => {
    const race = raceForTwo(2);
    expect(race.racers.map(({ name, isPlayer }) => [name, isPlayer])).toEqual([["You", true], ["Ben", true], [expect.any(String), false], [expect.any(String), false]]);
    expect(race.racers[BEN]).toMatchObject({ carId: "arrow", paint: "#1c7ed6" });
    race.rankRacers();
    expect([race.racers[ANA].place, race.racers[BEN].place].sort()).toEqual([3, 4]);
  });

  test("each person drives only their own car", () => {
    const race = raceForTwo();
    toTheStart(race);
    run(race, 2, [GO, NO_INPUT]);
    expect(race.racers[ANA].car.speed).toBeGreaterThan(10);
    expect(race.racers[BEN].car.speed).toBeLessThan(3);
  });

  test("the autopilot takes over for someone who left", () => {
    const race = raceForTwo();
    toTheStart(race);
    run(race, 3, [NO_INPUT, undefined]);
    expect(race.racers[BEN].car.speed).toBeGreaterThan(8);
  });

  test("keeps score, boost and horn apart", () => {
    const race = raceForTwo();
    toTheStart(race);
    run(race, 1, [{ ...GO, horn: true }, GO]);
    expect(race.racers[ANA].vehicle.isSounding).toBe(true);
    expect(race.racers[BEN].vehicle.isSounding).toBe(false);
    expect(race.seats[ANA].style).not.toBe(race.seats[BEN].style);
  });

  test("goes on until everyone has finished", () => {
    const race = raceForTwo(0);
    toTheStart(race);
    const finished = new Set<number>();
    for (let t = 0; t < 180 && race.phase !== "finished"; t += physics.stepSeconds) {
      race.step([undefined, undefined]);
      for (const { id, finishTime } of race.racers) if (finishTime !== undefined) finished.add(id);
      if (finished.size === 1) expect(race.phase).toBe("racing");
    }
    expect(finished.size).toBe(2);
    expect(race.phase).toBe("finished");
  });

  test("only puts back the driver who asked", () => {
    const race = raceForTwo(0);
    toTheStart(race);
    run(race, 3, [undefined, undefined]);
    race.news.clear();
    race.respawnPlayer(BEN);
    expect(race.news.readFor(ANA)).toMatchObject([{ type: "respawn", racerId: BEN, isPlayer: false }]);
    expect(race.news.readFor(BEN)).toMatchObject([{ type: "respawn", racerId: BEN, isPlayer: true }]);
  });
});

describe("boosting into another person", () => {
  test("takes them down, and both hear their side of it", () => {
    const race = raceForTwo(0);
    toTheStart(race);
    run(race, 5, [undefined, undefined]);
    race.news.clear();
    const pose = { ...race.racers[BEN].vehicle };
    const side = { x: Math.cos(pose.heading), z: Math.sin(pose.heading) };
    const attacker: Partial<VehicleState> = { x: pose.x - side.x * TOUCHING_M, z: pose.z - side.z * TOUCHING_M, vx: pose.vx + side.x * 8, vz: pose.vz + side.z * 8, boostCharge: 1 };
    Object.assign(race.racers[ANA].vehicle, pose, attacker);
    race.racers[BEN].vehicle.boostCharge = 0;
    run(race, 1 / 60, [{ ...GO, boost: true }, GO]);
    const heard = (id: number): RaceEvent[] => race.news.readFor(id).filter(({ type }) => type === "takedown");
    expect(heard(ANA)).toMatchObject([{ byId: ANA, victimId: BEN, isByPlayer: true, isOfPlayer: false }]);
    expect(heard(BEN)).toMatchObject([{ isByPlayer: false, isOfPlayer: true }]);
    expect(race.racers[BEN].isWrecked).toBe(true);
  });
});
