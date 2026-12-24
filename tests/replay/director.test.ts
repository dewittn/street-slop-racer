import { beforeAll, describe, expect, test } from "bun:test";
import settings from "../../config/replay.json";
import { Director } from "../../src/replay/director";
import type { Film } from "../../src/replay/film";
import { FilmMaker } from "../../src/replay/film-maker";
import { findHighlights } from "../../src/replay/highlights";
import { PlayerPath } from "../../src/replay/player-path";
import { RaceTape } from "../../src/replay/race-tape";
import { poseFor, type Shot } from "../../src/replay/shots";
import { Sight } from "../../src/replay/sight";
import type { City } from "../../src/world/city";
import { NO_INPUT } from "../../src/sim/vehicle";
import { FRAME, hillCourse } from "../hill-race";
import { loadRussianHill } from "../russian-hill";

const { shortest, longest } = settings.cutting;
let city: City;
let film: Film;
let path: PlayerPath;
let sight: Sight;
let shots: Shot[];

beforeAll(async () => {
  city = await loadRussianHill();
  film = filmWildRace(city);
  path = new PlayerPath(film);
  sight = new Sight(city);
  shots = [...new Director(path, sight).plan()];
});

function filmWildRace(place: City, carId = "comet"): Film {
  const { makeRace } = hillCourse(place, false);
  const setup = { traffic: "light", rivals: 3, speed: "extreme", carId } as const;
  const [race, helper] = [makeRace(setup), makeRace(setup)];
  const tape = new RaceTape();
  while (race.phase !== "finished" && race.time < 90) {
    const input = race.phase === "countdown" ? NO_INPUT : helper.demoInput(0);
    const steersIntoWall = race.time % 14 > 11 && !race.player.isWrecked;
    tape.drive(race, FRAME, steersIntoWall ? { ...input, throttle: 1, brake: 0, steer: 0.7 } : input);
    helper.update(FRAME, NO_INPUT);
    Object.assign(helper.player.vehicle, race.player.vehicle);
  }
  for (let i = 0; i < 180; i++) tape.drive(race, FRAME, NO_INPUT);
  const maker = new FilmMaker(tape, makeRace(setup));
  while (maker.shootFrame());
  return maker.film;
}

function blockedShare(shot: Shot, path: PlayerPath): number {
  let blocked = 0;
  const samples = 40;
  for (let i = 0; i < samples; i++) {
    const time = shot.from + ((i + 0.5) / samples) * (shot.to - shot.from);
    const { eye } = poseFor(shot, path, time, (point) => sight.groundAt(point));
    const car = path.at(time);
    blocked += Number(!sight.isClear(eye, { ...car, y: car.y + 0.9 }));
  }
  return blocked / samples;
}

function sceneLength({ scene }: Shot): number {
  return scene.to - scene.from;
}

describe("the director", () => {
  test("fills the whole film without gaps", () => {
    expect(shots[0].from).toBeCloseTo(film.startsAt);
    expect(shots[shots.length - 1].to).toBeCloseTo(film.endsAt);
    shots.slice(1).forEach(({ from }, i) => expect(from).toBeCloseTo(shots[i].to, 3));
  });

  test("never cuts too often, and never holds one shot for too long", () => {
    for (const shot of shots) {
      const length = shot.to - shot.from;
      if (sceneLength(shot) > shortest) expect(length).toBeGreaterThan(shortest - 0.02);
      expect(length).toBeLessThan(longest + shortest);
    }
  });

  test("shots are hardly ever blocked by a building, a tree or a hill", () => {
    const other = new PlayerPath(filmWildRace(city, "hauler"));
    const otherShots = [...new Director(other, sight).plan()];
    const shares = [...shots.map((shot) => blockedShare(shot, path)), ...otherShots.map((shot) => blockedShare(shot, other))];
    expect(shares.reduce((total, share) => total + share, 0) / shares.length).toBeLessThan(0.04);
    expect(Math.max(...shares)).toBeLessThan(0.4);
  });

  test("uses several kinds of shot and rarely repeats one", () => {
    expect(new Set(shots.map(({ kind }) => kind)).size).toBeGreaterThanOrEqual(4);
    const repeats = shots.slice(1).filter(({ kind }, i) => kind === shots[i].kind).length;
    expect(repeats).toBeLessThan(shots.length / 3);
  });

  test("shows a crash from before the hit until the car is back, in one shot", () => {
    const wrecks = findHighlights(path).filter(({ kind }) => kind === "wreck");
    expect(wrecks.length).toBeGreaterThan(0);
    for (const { at } of wrecks) {
      const shot = shots.find(({ from, to }) => from <= at && to > at);
      expect(shot?.to).toBeGreaterThan(at + 1.2);
      if (shot && shot.scene.from < at - 2) expect(shot.from).toBeLessThan(at - 0.5);
    }
  });

  test("no shot carries on across a jump back to the course", () => {
    const respawns = film.events.filter(({ event }) => event.type === "respawn" && event.isPlayer);
    for (const { at } of respawns) expect(shots.some(({ from, to }) => from < at - 0.01 && to > at + 0.01)).toBe(false);
  });

  test("can stay with one kind of camera", () => {
    const chase = [...new Director(path, sight).plan(["chase"])];
    expect(new Set(chase.map(({ kind }) => kind))).toEqual(new Set(["chase"]));
    expect(chase.length).toBeLessThan(shots.length);
    const roadside = [...new Director(path, sight).plan(["trackside"])];
    expect(roadside.filter(({ kind }) => kind === "trackside").length).toBeGreaterThan(roadside.length / 2);
  });
});
