import { beforeAll, describe, expect, test } from "bun:test";
import settings from "../../../config/online.json";
import physics from "../../../config/physics.json";
import { RaceHost } from "../../../server/online/race-host";
import type { Tick } from "../../../src/online/protocol";
import { unpackRacer } from "../../../src/online/rows";
import { NO_INPUT } from "../../../src/sim/vehicle";
import derby from "../../../config/derby.json";
import { requestRush } from "../../../src/app/rush-request";
import { requestDerby } from "../../../src/course/derby";
import { requestFreeDrive } from "../../../src/course/free-drive";
import type { RaceRequest } from "../../../src/course/types";
import { timedRunFor } from "../../../src/sim/timed-run";
import { gameOn, hillCourse, streetsOf, type HillCourse } from "../../hill-race";
import { loadRussianHill } from "../../russian-hill";

const GO = { ...NO_INPUT, throttle: 1 };
const { ticksPerSecond, ticksPerUpdate, catchUpSeconds } = settings.race;
let course: HillCourse;

beforeAll(async () => {
  course = hillCourse(await loadRussianHill(), false);
});

function hostRace(accepts: () => boolean = () => true) {
  let now = 0;
  const race = course.makeRace({ traffic: "light" }, [{ name: "Ben", carId: "arrow" }]);
  const ticks: Tick[] = [];
  const host = new RaceHost(7, race, { onOver: () => undefined, now: () => now });
  host.seat(10, 0, (tick) => {
    if (accepts()) ticks.push(tick);
    return accepts();
  });
  host.seat(11, 1, () => true);
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * ticksPerSecond; i++) {
      now += 1000 / ticksPerSecond;
      host.advance();
    }
  };
  return { race, host, ticks, run, skip: (seconds: number) => (now += seconds * 1000) };
}

describe("running a race for other computers", () => {
  test("keeps real time and sends news at a steady rate", () => {
    const { ticks, run } = hostRace();
    run(1);
    expect(ticks).toHaveLength(1 + ticksPerSecond / ticksPerUpdate);
    expect(ticks.at(-1)!.step).toBeCloseTo(1 / physics.stepSeconds, -1);
  });

  test("slows down instead of racing to catch up after a hiccup", () => {
    const { ticks, run, skip } = hostRace();
    run(0.5);
    const before = ticks.at(-1)!.step;
    skip(10);
    run(2 / ticksPerSecond);
    expect(ticks.at(-1)!.step - before).toBeLessThanOrEqual(catchUpSeconds / physics.stepSeconds + 5);
  });

  test("drives each car with the controls its own player sent", () => {
    const { race, host, ticks, run } = hostRace();
    host.ready(10);
    host.ready(11);
    while (race.phase === "countdown") run(0.1);
    for (let i = 0; i < 20; i++) {
      host.drive(10, { type: "drive", race: 7, from: ticks.at(-1)!.step + 1, steps: 12, input: GO });
      run(0.1);
    }
    expect(race.racers[0].car.speed).toBeGreaterThan(8);
    expect(race.racers[1].car.speed).toBeLessThan(3);
    host.leave(11);
    run(2);
    expect(race.racers[1].car.speed).toBeGreaterThan(5);
  });

  test("keeps news for someone whose connection is clogged", () => {
    let isClogged = false;
    const { race, ticks, run } = hostRace(() => !isClogged);
    run(0.1);
    isClogged = true;
    while (race.phase === "countdown") run(0.1);
    isClogged = false;
    ticks.length = 0;
    run(0.1);
    expect(ticks[0].events.filter(({ type }) => type === "go")).toHaveLength(1);
  });

  test("the first message has all the traffic, later ones mostly what's close", () => {
    const { ticks, run, race } = hostRace();
    expect(ticks[0].traffic).toHaveLength(race.traffic.length);
    run(0.2);
    expect(ticks.at(-1)!.traffic.length).toBeLessThan(race.traffic.length);
  });
});

describe("running the other games", () => {
  function hostGame(request: RaceRequest) {
    let now = 0;
    let endings = 0;
    const race = gameOn(course.city, request).makeRace({}, [{ name: "Ben", carId: "arrow" }]);
    const runs = race.seats.flatMap(() => timedRunFor(request) ?? []);
    const host = new RaceHost(7, race, { runs, onOver: () => endings++, now: () => now });
    const ticks: Tick[][] = [[], []];
    for (const seat of [0, 1]) {
      host.seat(10 + seat, seat, (tick) => ticks[seat].push(JSON.parse(JSON.stringify(tick)) as Tick) > 0);
      host.ready(10 + seat);
    }
    const run = (seconds: number) => {
      for (let i = 0; i < seconds * ticksPerSecond; i++) {
        now += 1000 / ticksPerSecond;
        host.advance();
      }
    };
    const heard = (seat: number) => ticks[seat].flatMap(({ events }) => events.map(({ type }) => type));
    return { race, host, runs, run, heard, last: (seat: number) => ticks[seat].at(-1)!, endings: () => endings };
  }

  const inDerby = () => hostGame(requestDerby(streetsOf(course.city, "light"), 30)!);
  const inRush = () => hostGame(requestRush(streetsOf(course.city), 5)!);

  test("a derby runs on one clock and ends for everyone at once", () => {
    const { run, last, heard, endings, race } = inDerby();
    run(30);
    expect(last(0).own.run!.clock.secondsLeft).toBe(last(1).own.run!.clock.secondsLeft);
    expect(last(0).phase).toBe("racing");
    run(derby.clock.seconds);
    expect([last(0).phase, last(1).phase, race.phase]).toEqual(["finished", "finished", "finished"]);
    expect(heard(0).filter((type) => type === "time-up")).toHaveLength(1);
    expect(endings()).toBe(1);
  });

  test("a rush ends for each person when their own time is up", () => {
    const { run, last, runs, race } = inRush();
    run(5);
    runs[1].clock.secondsLeft += 20;
    while (last(0).phase !== "finished") run(1);
    expect(last(1).phase).toBe("racing");
    expect(race.phase).toBe("racing");
    run(25);
    expect(last(1).phase).toBe("finished");
    expect(race.phase).toBe("finished");
  });

  test("each person's score decides the places everyone sees", () => {
    const { run, last, runs } = inDerby();
    run(4);
    runs[1].follow({ time: 0, player: { vehicle: { vx: 0, vz: 0 } } as never }, [{ type: "ram", count: 1 }]);
    run(0.1);
    expect(last(0).own.run).toMatchObject({ score: { cars: 0 } });
    expect(last(1).own.run).toMatchObject({ score: { cars: 1 } });
    const shown = last(0).racers.map(unpackRacer);
    expect(shown.map(({ score, place }) => [score, place])).toEqual([[0, 2], [1, 1]]);
  });

  test("the car of someone who leaves stops, and the game goes on without them", () => {
    const { run, host, race, last } = hostGame(requestFreeDrive(streetsOf(course.city), 30)!);
    for (let i = 0; i < 20; i++) {
      host.drive(11, { type: "drive", race: 7, from: last(1).step + 1, steps: 12, input: GO });
      run(0.1);
    }
    expect(race.racers[1].car.speed).toBeGreaterThan(8);
    host.leave(11);
    run(6);
    expect(race.racers[1].car.speed).toBeLessThan(1);
    expect(last(0).phase).toBe("racing");
  });

  test("a derby doesn't wait for the clock of someone who left", () => {
    const { run, host, race } = inDerby();
    run(5);
    host.leave(11);
    run(derby.clock.seconds);
    expect(race.phase).toBe("finished");
  });

  test("a car stands still while its driver is still loading", () => {
    const { race, run } = (() => {
      let now = 0;
      const free = gameOn(course.city, requestFreeDrive(streetsOf(course.city), 30)!).makeRace({}, [{ name: "Ben", carId: "arrow" }]);
      const host = new RaceHost(7, free, { onOver: () => undefined, now: () => now });
      host.seat(10, 0, () => true);
      return { race: free, run: (ticks: number) => Array.from({ length: ticks }, () => ((now += 1000 / ticksPerSecond), host.advance())) };
    })();
    const { x, z } = race.racers[0].vehicle;
    run(3 * ticksPerSecond);
    expect(Math.hypot(race.racers[0].vehicle.x - x, race.racers[0].vehicle.z - z)).toBeLessThan(3);
  });
});
