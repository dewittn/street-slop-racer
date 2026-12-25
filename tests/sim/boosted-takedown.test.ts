import { beforeAll, describe, expect, test } from "bun:test";
import duels from "../../config/duels.json";
import { Film } from "../../src/replay/film";
import { FilmView } from "../../src/replay/film-view";
import type { Race } from "../../src/sim/race";
import type { RaceEvent, VehicleState } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import { FRAME, hillCourse, type HillCourse } from "../hill-race";
import { loadHillWithEmptyKerbs } from "../russian-hill";

const { boosted } = duels.takedown;
const PLAYER = 0;
const RIVAL = 1;
const TOUCHING_M = 1.95;
const BUMPER_TO_BUMPER_M = 4.65;
let course: HillCourse;

beforeAll(async () => {
  course = hillCourse(await loadHillWithEmptyKerbs(), false);
});

type Attack = { by?: number; closing?: number; isBoosting?: boolean; isBehind?: boolean; aheadM?: number };

function raceAtSpeed(): Race {
  const race = course.makeRace({ rivals: 1, speed: "fast" });
  while (race.time < 5) race.update(FRAME, { ...NO_INPUT, brake: 1 });
  return race;
}

function attack(race: Race, { by = PLAYER, closing = 8, isBoosting = true, isBehind = false, aheadM = 0 }: Attack): RaceEvent[] {
  const pose = { ...race.racers[RIVAL].vehicle };
  const forwards = { x: Math.sin(pose.heading), z: -Math.cos(pose.heading) };
  const towards = isBehind ? forwards : { x: Math.cos(pose.heading), z: Math.sin(pose.heading) };
  const gap = isBehind ? BUMPER_TO_BUMPER_M : TOUCHING_M;
  const attacker: Partial<VehicleState> = {
    x: pose.x - towards.x * gap + forwards.x * aheadM,
    z: pose.z - towards.z * gap + forwards.z * aheadM,
    vx: pose.vx + towards.x * closing,
    vz: pose.vz + towards.z * closing,
    boostCharge: isBoosting ? 1 : 0,
  };
  Object.assign(race.racers[by].vehicle, pose, attacker);
  Object.assign(race.racers[PLAYER + RIVAL - by].vehicle, pose, { boostCharge: 0 });
  const { autopilot } = race.racers[RIVAL];
  autopilot.decide = () => ({ ...NO_INPUT, throttle: 1, boost: by === RIVAL });
  return race.update(FRAME, { ...NO_INPUT, throttle: 1, boost: by === PLAYER });
}

const takedowns = (events: readonly RaceEvent[]) => events.filter(({ type }) => type === "takedown");

describe("boosting into a rival", () => {
  test("takes it down from the side and from behind, with no wall needed", () => {
    for (const isBehind of [false, true]) {
      const race = raceAtSpeed();
      expect(takedowns(attack(race, { isBehind }))).toMatchObject([{ byId: PLAYER, victimId: RIVAL, isByPlayer: true }]);
      expect(race.racers[RIVAL]).toMatchObject({ isWrecked: true, isTumbling: true });
      expect(race.player.isWrecked).toBe(false);
    }
  });

  test("counts as your hit when you're pulling ahead as you swerve", () => {
    expect(takedowns(attack(raceAtSpeed(), { aheadM: 1.5 }))).toMatchObject([{ isByPlayer: true }]);
  });

  test("does nothing without boost, or with only a light touch", () => {
    expect(takedowns(attack(raceAtSpeed(), { isBoosting: false }))).toEqual([]);
    expect(takedowns(attack(raceAtSpeed(), { closing: boosted.minSpeed / 2 }))).toEqual([]);
  });

  test("rolls the rival over, then puts it back on its wheels on the course", () => {
    const race = raceAtSpeed();
    const rival = race.racers[RIVAL];
    attack(race, {});
    let mostRoll = 0;
    const events: RaceEvent[] = [];
    for (let t = 0; t < boosted.seconds + 0.5 && rival.isWrecked; t += FRAME) {
      mostRoll = Math.max(mostRoll, Math.abs(rival.vehicle.roll));
      events.push(...race.update(FRAME, NO_INPUT));
    }
    expect(mostRoll).toBeGreaterThan(Math.PI / 2);
    expect(events.filter(({ type }) => type === "respawn")).toMatchObject([{ racerId: RIVAL }]);
    expect(rival.isTumbling).toBe(false);
    expect(Math.abs(rival.vehicle.roll)).toBeLessThan(0.5);
    expect(rival.route.line.nearest(rival.vehicle).distance).toBeLessThan(4);
  });

  test("shows the roll in a replay too", () => {
    const race = raceAtSpeed();
    const film = new Film(race, 3, FRAME);
    film.shoot(race);
    attack(race, {});
    for (let i = 0; i < 2; i++) {
      film.shoot(race);
      race.update(FRAME, NO_INPUT);
    }
    const view = new FilmView(film);
    view.show(film.startsAt);
    expect(view.racers[RIVAL].isTumbling).toBe(false);
    view.show(film.endsAt);
    expect(view.racers[RIVAL].isTumbling).toBe(true);
  });
});

describe("a rival that boosts into you", () => {
  test("takes you down, whether or not walls can wreck you", () => {
    for (const canWreck of [true, false]) {
      const race = raceAtSpeed();
      race.canWreck = canWreck;
      expect(takedowns(attack(race, { by: RIVAL }))).toMatchObject([{ byId: RIVAL, victimId: PLAYER, isOfPlayer: true }]);
      expect(race.player).toMatchObject({ isWrecked: true, isTumbling: true });
    }
  });

  test("can't do it again while you're just back on the course", () => {
    const race = raceAtSpeed();
    race.respawnPlayer();
    race.update(FRAME, NO_INPUT);
    expect(takedowns(attack(race, { by: RIVAL }))).toEqual([]);
  });
});

test("a car that crosses the finish line on its roof stays there", () => {
  const race = raceAtSpeed();
  attack(race, { by: RIVAL });
  race.player.finishTime = race.time;
  for (let t = 0; t < boosted.seconds + 1; t += FRAME) race.update(FRAME, NO_INPUT);
  expect(race.player).toMatchObject({ isWrecked: true, isTumbling: true });
});
