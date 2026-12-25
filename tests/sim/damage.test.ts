import { beforeAll, describe, expect, test } from "bun:test";
import tuning from "../../config/damage.json";
import { Film } from "../../src/replay/film";
import { damageFromHit, damageFromProp } from "../../src/sim/damage";
import type { Race } from "../../src/sim/race";
import type { DamageEvent, RaceEvent } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import { FRAME, hillCourse, waitForLoneSedan, type HillCourse } from "../hill-race";
import { loadHillWithEmptyKerbs } from "../russian-hill";

const { breaksAt, harmlessBelow } = tuning.car;
let course: HillCourse;

beforeAll(async () => {
  course = hillCourse(await loadHillWithEmptyKerbs(), false);
});

function racing(takesDamage = true): Race {
  const race = course.makeRace({ traffic: "heavy" });
  race.takesDamage = takesDamage;
  while (race.time < tuning.graceSeconds) race.update(FRAME, { ...NO_INPUT, brake: 1 });
  race.player.sinceRespawn = Infinity;
  return race;
}

function ram(race: Race, closing: number): RaceEvent[] {
  const target = waitForLoneSedan(race);
  const [dirX, dirZ] = [Math.sin(target.heading), -Math.cos(target.heading)];
  const speed = target.speed + closing;
  Object.assign(race.player.vehicle, { x: target.x - dirX * 6, z: target.z - dirZ * 6, y: target.y, heading: target.heading, vx: dirX * speed, vz: dirZ * speed, yawRate: 0 });
  const events: RaceEvent[] = [];
  for (let i = 0; i < 0.8 / FRAME && !events.some(({ type }) => type === "traffic-hit"); i++) events.push(...race.update(FRAME, NO_INPUT));
  return events;
}

const hurts = (events: readonly RaceEvent[]) => events.filter((event): event is DamageEvent => event.type === "damage");

describe("how much a hit does", () => {
  test("nothing when it's gentle, everything when it's fast enough", () => {
    expect(damageFromHit(harmlessBelow, "car")).toBe(0);
    expect(damageFromHit(breaksAt, "car")).toBe(1);
    expect(damageFromHit(breaksAt * 3, "car")).toBe(1);
    expect(damageFromHit(20, "car")).toBeGreaterThan(damageFromHit(12, "car"));
  });

  test("trees do a little, posts even less", () => {
    expect(damageFromProp(100, "tree")).toBe(tuning.props.tree);
    expect(damageFromProp(100, "lamp")).toBeLessThan(damageFromProp(100, "tree"));
    expect(damageFromProp(5, "tree")).toBeLessThan(damageFromProp(20, "tree"));
  });
});

describe("a car that takes damage", () => {
  test("is as good as new when the setting is off", () => {
    const race = racing(false);
    expect(hurts(ram(race, 20))).toEqual([]);
    expect(race.player.vehicle.damage).toBe(0);
  });

  test("keeps the damage from every hit until it breaks down, then comes back whole", () => {
    const race = racing();
    const totals: number[] = [];
    for (let i = 0; i < 12 && !race.player.isWrecked; i++) totals.push(...hurts(ram(race, 20)).map(({ total }) => total));
    expect(totals.length).toBeGreaterThan(1);
    expect(totals).toEqual([...totals].sort((a, b) => a - b));
    expect(totals.at(-1)).toBe(1);
    expect(race.player).toMatchObject({ isWrecked: true, isTumbling: true });
    const events: RaceEvent[] = [];
    for (let i = 0; i < 5 / FRAME && race.player.isWrecked; i++) events.push(...race.update(FRAME, NO_INPUT));
    expect(events.some(({ type }) => type === "respawn")).toBe(true);
    expect(race.player.vehicle.damage).toBe(0);
  });

  test("breaks down at once when the hit is hard enough", () => {
    const race = racing();
    const events = ram(race, breaksAt + 8);
    expect(hurts(events)).toMatchObject([{ total: 1, isPlayer: true }]);
    expect(events).toContainEqual(expect.objectContaining({ type: "crash", isWreck: true, racerId: 0 }));
  });

  test("isn't repaired by asking to be put back on the course", () => {
    const race = racing();
    ram(race, 18);
    const { damage } = race.player.vehicle;
    expect(damage).toBeGreaterThan(0);
    race.respawnPlayer();
    expect(race.player.vehicle.damage).toBe(damage);
  });
});

test("a replay that jumps ahead knows the damage since the last wreck", () => {
  const film = new Film(course.makeRace(), 2, FRAME);
  const hurt = (total: number) => ({ type: "damage", racerId: 0, total }) as DamageEvent;
  const wreck = { type: "crash", racerId: 0, isWreck: true } as RaceEvent;
  film.note(1, [hurt(0.2)]);
  film.note(2, [hurt(1), wreck]);
  film.note(3, [hurt(0.1)]);
  film.note(4, [hurt(0.3)]);
  expect(film.damageAt(1.5)).toEqual([hurt(0.2)]);
  expect(film.damageAt(2.5)).toEqual([]);
  expect(film.damageAt(5)).toEqual([hurt(0.1), hurt(0.3)]);
});
