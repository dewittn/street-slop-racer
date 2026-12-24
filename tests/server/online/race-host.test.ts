import { beforeAll, describe, expect, test } from "bun:test";
import settings from "../../../config/online.json";
import physics from "../../../config/physics.json";
import { RaceHost } from "../../../server/online/race-host";
import type { Tick } from "../../../src/online/protocol";
import { NO_INPUT } from "../../../src/sim/vehicle";
import { hillCourse, type HillCourse } from "../../hill-race";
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
  const host = new RaceHost(7, race, () => undefined, () => now);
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
