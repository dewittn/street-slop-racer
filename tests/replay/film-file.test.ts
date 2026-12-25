import { beforeAll, describe, expect, test } from "bun:test";
import { Film } from "../../src/replay/film";
import { packFilm, unpackFilm } from "../../src/replay/film-file";
import { FilmMaker } from "../../src/replay/film-maker";
import { FilmView } from "../../src/replay/film-view";
import { RaceTape } from "../../src/replay/race-tape";
import { routeOn, stageOf } from "../../src/replay/saved-replay";
import { NO_INPUT } from "../../src/sim/vehicle";
import { FRAME, hillCourse, type HillCourse } from "../hill-race";
import { loadRussianHill } from "../russian-hill";

const SECONDS = 15;
let course: HillCourse;
let film: Film;
let packed: Uint8Array<ArrayBuffer>;

beforeAll(async () => {
  course = hillCourse(await loadRussianHill(), false);
  const setup = { traffic: "heavy", rivals: 2, speed: "fast" } as const;
  const race = course.makeRace(setup);
  const tape = new RaceTape(true);
  while (race.worldTime < SECONDS) {
    if (Math.abs(race.worldTime - 9) < FRAME / 2) tape.respawn(race);
    tape.drive(race, FRAME, NO_INPUT);
  }
  const maker = new FilmMaker(tape, course.makeRace(setup));
  while (maker.shootFrame());
  film = maker.film;
  packed = await packFilm(film);
});

describe("a saved film", () => {
  test("shows the same race when it's opened again", async () => {
    const [before, after] = [new FilmView(film), new FilmView(await unpackFilm(packed))];
    for (let time = film.startsAt; time < film.endsAt; time += 0.37) {
      before.show(time);
      after.show(time);
      expect(after.phase).toBe(before.phase);
      expect(after.traffic.map(({ id, kind, paint }) => ({ id, kind, paint }))).toEqual(before.traffic.map(({ id, kind, paint }) => ({ id, kind, paint })));
      const cars = [...before.racers.map(({ vehicle }, i) => [vehicle, after.racers[i].vehicle]), ...before.traffic.map((car, i) => [car, after.traffic[i]])];
      for (const [a, b] of cars) {
        expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.05);
        expect(Math.abs(Math.sin((a.heading - b.heading) / 2))).toBeLessThan(0.005);
      }
    }
  });

  test("keeps its length, its events and its cuts", async () => {
    const opened = await unpackFilm(packed);
    expect([opened.startsAt, opened.endsAt, opened.frames]).toEqual([film.startsAt, film.endsAt, film.frames]);
    expect(opened.events).toEqual(film.events);
    const cuts = (each: Film) => Array.from({ length: each.frames - 1 }, (_, i) => i).filter((frame) => each.isCut(frame));
    expect(cuts(film).length).toBeGreaterThan(0);
    expect(cuts(opened)).toEqual(cuts(film));
    expect(opened.travelled[opened.frames - 1]).toBeCloseTo(film.travelled[film.frames - 1], 0);
  });

  test("takes a small part of the room it needs in memory", () => {
    expect(packed.length).toBeLessThan(film.bytes / 5);
  });

  test("says so when it's damaged", () => {
    expect(unpackFilm(packed.slice(0, packed.length / 2))).rejects.toThrow();
    expect(unpackFilm(new Uint8Array([1, 2, 3]))).rejects.toThrow();
  });
});

test("the course of a saved replay comes back as it was", () => {
  const { route } = course;
  const stage = structuredClone(stageOf({ route, draft: { isCircuit: false, isOpen: false, usesStops: true, laps: 1, stops: [], closedEdges: new Set([4, 7]) } }, ["buildings", "trees"]));
  expect(stage.closedEdges).toEqual([4, 7]);
  expect(stage.surveyed).toEqual(["buildings", "trees"]);
  const { line, ...rest } = routeOn(stage);
  const { line: original, ...expected } = route;
  expect(rest).toEqual(expected);
  expect(line.points).toEqual([...original.points]);
  expect(line.length).toBe(original.length);
});
