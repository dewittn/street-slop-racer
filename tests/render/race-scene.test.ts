import { afterAll, beforeAll, expect, test } from "bun:test";
import { Group, Mesh, Sprite } from "three";
import { CityLights } from "../../src/render/lights/city-lights";
import { moodFor } from "../../src/render/mood";
import { CarFleet } from "../../src/render/race/cars/car-fleet";
import { GhostCar } from "../../src/render/race/cars/ghost-car";
import { NameTags } from "../../src/render/race/cars/name-tags";
import { CourseFurniture } from "../../src/render/race/course/course-furniture";
import { RaceEffects } from "../../src/render/race/effects/race-effects";
import { SpeedLines } from "../../src/render/race/effects/speed-lines";
import { Sky } from "../../src/render/race/stage/sky";
import { StreetGuide } from "../../src/sim/street-guide";
import { useBlankDocument } from "../blank-document";
import { hillCourse } from "../hill-race";
import { loadRussianHill } from "../russian-hill";

const { document: realDocument, window: realWindow } = globalThis as { document?: unknown; window?: unknown };

beforeAll(() => {
  useBlankDocument();
  Object.assign(globalThis, { window: { matchMedia: () => ({ matches: false }) } });
});

afterAll(() => void Object.assign(globalThis, { document: realDocument, window: realWindow }));

test("everything a race draws has a name", async () => {
  const city = await loadRussianHill();
  const { route, makeRace } = hillCourse(city, false);
  const race = makeRace({ rivals: 2 });
  const mood = moodFor("night");
  const lights = new CityLights();
  lights.use(mood.lights);
  const scene = new Group().add(
    new CarFleet(race, city, mood.look, lights).group,
    new RaceEffects(city, race, mood.look, lights).group,
    new CourseFurniture(route, city, new StreetGuide(city, new Set()), lights).group,
    new GhostCar("comet").group,
    new NameTags(race.racers, race.racers.map(({ id }) => id)).group,
    new SpeedLines().group,
    new Sky(mood).dome,
  );
  const names: string[] = [];
  scene.traverse((node) => {
    if (node instanceof Mesh || node instanceof Sprite) names.push(node.name);
  });
  expect(names.length).toBeGreaterThan(50);
  expect(names.filter((name) => !name)).toEqual([]);
});
