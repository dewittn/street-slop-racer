import { beforeAll, describe, expect, test } from "bun:test";
import settings from "../../config/replay.json";
import type { Film } from "../../src/replay/film";
import { FilmMaker } from "../../src/replay/film-maker";
import { FilmView } from "../../src/replay/film-view";
import { RaceTape } from "../../src/replay/race-tape";
import type { RaceEvent } from "../../src/sim/types";
import { NO_INPUT } from "../../src/sim/vehicle";
import type { City } from "../../src/world/city";
import { FRAME, hillCourse } from "../hill-race";
import { loadRussianHill } from "../russian-hill";

type Moment = { at: number; racers: { x: number; z: number }[]; traffic: Map<number, { x: number; z: number }>; place: number; draft: number };

const FILMED_CLOSELY_M = settings.film.closeUpM - 5;
let city: City;
let film: Film;
let events: RaceEvent[];
let moments: Moment[];
let brokenAtEnd: number[];
let finishTime: number;

beforeAll(async () => {
  city = await loadRussianHill();
  const { makeRace } = hillCourse(city, false);
  const setup = { traffic: "heavy", rivals: 3, speed: "extreme" } as const;
  const race = makeRace(setup);
  const tape = new RaceTape(true);
  events = [];
  moments = [];
  const drive = () => {
    if (race.time > 8 && race.time < 8.02) tape.respawn(race);
    events.push(...tape.drive(race, FRAME, NO_INPUT));
    const racers = race.racers.map(({ vehicle: { x, z } }) => ({ x, z }));
    moments.push({ at: race.worldTime, racers, traffic: new Map(race.traffic.map(({ id, x, z }) => [id, { x, z }])), place: race.player.place, draft: Math.max(...race.racers.map(({ vehicle }) => vehicle.slipstream)) });
  };
  while (race.phase !== "finished") drive();
  finishTime = race.player.finishTime ?? 0;
  for (let i = 0; i < 180; i++) drive();
  brokenAtEnd = [...race.brokenProps];
  const maker = new FilmMaker(tape, makeRace(setup));
  while (maker.shootFrame());
  film = maker.film;
});

describe("the film of a race", () => {
  test("shows every car where it was", () => {
    const view = new FilmView(film);
    for (const { at, racers, traffic } of moments.filter((_, i) => i % 7 === 0 && i > 0)) {
      if (at > film.endsAt) continue;
      view.show(at);
      racers.forEach(({ x, z }, i) => expect(Math.hypot(view.racers[i].vehicle.x - x, view.racers[i].vehicle.z - z)).toBeLessThan(1.2));
      for (const car of view.traffic) {
        const real = traffic.get(car.id);
        if (!real) continue;
        const isClose = Math.hypot(real.x - racers[0].x, real.z - racers[0].z) < FILMED_CLOSELY_M;
        expect(Math.hypot(car.x - real.x, car.z - real.z)).toBeLessThan(isClose ? 0.1 : 1);
      }
    }
  });

  test("remembers who was in a slipstream, for the wind streaks and the wind noise", () => {
    const view = new FilmView(film);
    const drafted = moments.filter(({ at, draft }) => draft > 0.3 && at < film.endsAt);
    expect(drafted.length).toBeGreaterThan(0);
    for (const { at, draft } of drafted) {
      view.show(at);
      expect(Math.abs(Math.max(...view.racers.map(({ vehicle }) => vehicle.slipstream)) - draft)).toBeLessThan(0.15);
    }
  });

  test("plays every event once, in order, at any pace", () => {
    const view = new FilmView(film);
    const played: RaceEvent[] = [];
    for (let time = 0; time < film.endsAt + 1; time += 0.0473) played.push(...view.advanceTo(time));
    expect(played).toEqual(events.slice(0, played.length));
    expect(events.length - played.length).toBeLessThan(4);
  });

  test("ends in the same state, and forgets broken trees when it goes back", () => {
    const view = new FilmView(film);
    expect(view.phase).toBe("countdown");
    view.show(film.endsAt);
    expect(view.phase).toBe("finished");
    expect(view.player.finishTime).toBeCloseTo(finishTime);
    expect([...view.brokenProps].sort()).toEqual(brokenAtEnd.sort());
    view.show(film.startsAt + 4);
    expect(view.phase).toBe("racing");
    expect(view.player.finishTime).toBeUndefined();
    expect(view.brokenProps.size).toBeLessThan(Math.max(1, brokenAtEnd.length));
  });

  test("never slides a car across town when it was put back", () => {
    const view = new FilmView(film);
    const respawn = film.events.find(({ event }) => event.type === "respawn" && event.isPlayer);
    if (!respawn) throw new Error("the film has no respawn");
    let last = { ...view.player.vehicle };
    let jumps = 0;
    view.show(respawn.at - 0.2);
    last = { ...view.player.vehicle };
    for (let time = respawn.at - 0.2; time < respawn.at + 0.2; time += 0.002) {
      view.show(time);
      const { x, z } = view.player.vehicle;
      if (Math.hypot(x - last.x, z - last.z) > 1) jumps++;
      last = { ...view.player.vehicle };
    }
    expect(jumps).toBeLessThanOrEqual(1);
  });

  test("isn't upset by a race that goes on after the replay was opened", () => {
    const { makeRace } = hillCourse(city, false);
    const race = makeRace();
    const tape = new RaceTape(true);
    for (let i = 0; i < 60; i++) tape.drive(race, FRAME, NO_INPUT);
    const maker = new FilmMaker(tape, makeRace());
    for (let i = 0; i < 60; i++) tape.drive(race, FRAME, NO_INPUT);
    while (maker.shootFrame());
    expect(maker.film.endsAt).toBeCloseTo(1, 1);
  });

  test("stays small enough for a race of several minutes", () => {
    const megabytesPerMinute = film.bytes / 1e6 / ((film.endsAt - film.startsAt) / 60);
    expect(megabytesPerMinute).toBeLessThan(20);
  });
});
