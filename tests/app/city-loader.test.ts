import { beforeEach, describe, expect, test } from "bun:test";
import { CityLoader, type CityOrder } from "../../src/app/city-loader";
import type { Point } from "../../src/geo/projection";
import type { CityView } from "../../src/render/world/city-view";
import type { WorldApi } from "../../src/world/api";
import type { City } from "../../src/world/city";
import { sceneryPart, type SurveySource } from "../../src/world/survey-sources";
import { areaOfHill, hillSources, type HillSources } from "../russian-hill";
import { Idle } from "./idle";

const START = { x: 120, z: -80 };
const ELSEWHERE = { ...areaOfHill, lat: areaOfHill.lat + 1 };
const SURVEYED: SurveySource[] = ["buildings", "uses", "places", "ground"];

let sources: HillSources;
let idle: Idle;
let painted: City[];
let disposed: number;
let builtAround: Point[];
let steps: string[];
let isOffline: boolean;
let carsLeft: number;
let loader: CityLoader;

function viewOf(city: City): CityView {
  painted.push(city);
  let left = 3;
  const view = {
    buildAround: (point: Point) => {
      builtAround.push(point);
      return --left <= 0;
    },
    moveTo: (point: Point) => void builtAround.push(point),
    setClosedEdges: () => undefined,
    dispose: () => void disposed++,
  };
  return view as unknown as CityView;
}

beforeEach(async () => {
  sources ??= await hillSources();
  idle = new Idle();
  painted = [];
  disposed = 0;
  builtAround = [];
  steps = [];
  isOffline = false;
  carsLeft = 3;
  const give = <T>(value: T) => (isOffline ? Promise.reject(new Error("offline")) : Promise.resolve(value));
  const api = {
    loadStreets: () => give(sources.streets),
    loadScenery: (_: unknown, wanted: SurveySource[] = SURVEYED) => give({ ...sources.scenery, surveyed: sceneryPart(wanted) }),
    loadTerrain: (_: unknown, wanted: SurveySource[] = SURVEYED) => give({ ...sources.terrain, isSurveyed: wanted.includes("ground") }),
    loadDrivingSide: () => Promise.reject(new Error("unknown")),
    loadSurvey: () => give({}),
  };
  loader = new CityLoader(api as unknown as WorldApi, { painter: { ready: () => Promise.resolve(), paint: viewOf }, whenIdle: idle.when, stockCars: () => --carsLeft <= 0 });
});

const planFor = (area = areaOfHill) => ({ area, network: sources.network, start: START });
const orderFor = (area = areaOfHill, surveyed?: SurveySource[]) =>
  ({ area, network: sources.network, surveyed, route: { startS: 0, line: { at: () => START } }, draft: { closedEdges: new Set() } }) as unknown as CityOrder;
const load = (order = orderFor()) =>
  loader.load(order, { announce: async (step) => void steps.push(step), onUnknownDrivingSide: () => void steps.push("guessed side") });
const arrive = () => Bun.sleep(5);

describe("a city", () => {
  test("is built on the spot when nobody planned it", async () => {
    const { city } = await load();
    expect(steps).toEqual(["scenery", "terrain", "guessed side", "city", "paint"]);
    expect(city.buildings.length).toBeGreaterThan(1000);
    expect(builtAround).toEqual([START]);
  });

  test("is built in small steps while you plan, so there's nothing left to do", async () => {
    loader.prepare(planFor());
    await arrive();
    expect(painted).toEqual([]);
    expect(idle.passAll()).toBeGreaterThan(10);
    expect(painted).toHaveLength(1);
    expect(builtAround.slice(0, 3)).toEqual([START, START, START]);
    expect(carsLeft).toBe(0);
    const { city } = await load();
    expect(city).toBe(painted[0]);
    expect(steps).toEqual(["guessed side", "paint"]);
  });

  test("is finished from where it was when you don't wait", async () => {
    loader.prepare(planFor());
    await arrive();
    for (let i = 0; i < 5; i++) idle.pass();
    const { city } = await load();
    expect(steps).toEqual(["guessed side", "city", "paint"]);
    expect(painted).toEqual([city]);
    expect(idle.pass()).toBe(0);
  });

  test("follows the start you pick, and is kept for the next race", async () => {
    loader.prepare(planFor());
    await arrive();
    idle.passAll();
    loader.prepare({ ...planFor(), start: { x: -200, z: 40 } });
    idle.passAll();
    expect(builtAround.at(-1)).toEqual({ x: -200, z: 40 });
    const first = await load();
    expect(await load()).toEqual(first);
    expect(painted).toHaveLength(1);
  });

  test("makes room for the next one", async () => {
    await load();
    loader.prepare(planFor(ELSEWHERE));
    await arrive();
    expect(disposed).toBe(1);
    idle.passAll();
    expect(painted).toHaveLength(2);
  });

  test("is built again when a race was run with other surveys", async () => {
    loader.prepare(planFor());
    await arrive();
    idle.passAll();
    await load(orderFor(areaOfHill, SURVEYED));
    expect(painted).toHaveLength(1);
    const { city } = await load(orderFor(areaOfHill, ["buildings"]));
    expect(city.surveyed).toEqual(["buildings"]);
    expect(painted).toHaveLength(2);
  });

  test("is asked for again after the download failed", async () => {
    isOffline = true;
    loader.prepare(planFor());
    await arrive();
    expect(idle.passAll()).toBe(1);
    expect(load()).rejects.toThrow("offline");
    await arrive();
    isOffline = false;
    expect((await load()).city.buildings.length).toBeGreaterThan(1000);
  });
});
