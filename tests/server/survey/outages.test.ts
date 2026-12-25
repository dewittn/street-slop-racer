import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config } from "../../../server/config";
import { DiskCache } from "../../../server/disk-cache";
import { Canopy, type OpenCanopy } from "../../../server/survey/canopy";
import { overtureTiles, type OpenArchive } from "../../../server/survey/overture";
import { Surveyor, type SurveyParts } from "../../../server/survey/surveyor";
import type { OsmData } from "../../../src/world/osm";
import { TreeSurvey } from "../../../src/world/tree-survey";
import { AREA, square } from "../../flat-world";

const PATIENCE_MS = 20;
const PLACE = { x: 1, y: 1, zoom: 14 };
const never = <T>() => new Promise<T>(() => undefined);
let folder: string;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "outages-"));
});
afterAll(() => rm(folder, { recursive: true }));

describe("a survey that isn't there", () => {
  const surveyed = { element: square(7, { building: "house", height: "8" }, { x: 60, z: 0 }, 20), key: "7", hasParts: false };
  const working: SurveyParts = { buildings: () => Promise.resolve([surveyed]), uses: () => Promise.resolve([]), places: () => Promise.resolve([]) };
  const map = () => Promise.resolve<OsmData>({ elements: [square(1, { building: "yes" }, { x: 0, z: 0 }, 20)] });
  const surveyorWith = (parts: Partial<SurveyParts>) =>
    new Surveyor({ ...config, survey: { patienceMs: PATIENCE_MS } }, new DiskCache(folder), { countryOf: () => Promise.resolve("us") }, { ...working, ...parts });

  test("is left out and said to be missing, while the others still count", async () => {
    const whole = await surveyorWith({}).improve(AREA, map(), true);
    expect(whole).toMatchObject({ surveyed: ["buildings", "uses", "places"], hasSurroundings: true });
    expect(whole.elements.map(({ id }) => id)).toEqual([1, 7]);
    const partly = await surveyorWith({ buildings: () => Promise.reject(new Error("down")) }).improve(AREA, map(), true);
    expect(partly).toMatchObject({ surveyed: ["uses", "places"], hasSurroundings: false });
    expect(partly.elements.map(({ id }) => id)).toEqual([1]);
  });

  test("doesn't hold up the game when it's slow", async () => {
    expect((await surveyorWith({ uses: never }).improve(AREA, map(), true)).surveyed).toEqual(["buildings", "places"]);
  });

  test("is an error for a city that was built with it", async () => {
    const down = surveyorWith({ buildings: () => Promise.reject(new Error("down")) });
    await expect(down.improve(AREA, map(), true, ["buildings"])).rejects.toThrow("down");
    expect((await down.improve(AREA, map(), true, ["uses"])).surveyed).toEqual(["uses"]);
  });

  test("isn't used for a city that was built without it", async () => {
    const plain = await surveyorWith({}).improve(AREA, map(), true, []);
    expect(plain).toMatchObject({ surveyed: [], hasSurroundings: false });
    expect(plain.elements.map(({ id }) => id)).toEqual([1]);
  });
});

describe("the archive of buildings", () => {
  const settings = { ...config.overture, requestTimeoutMs: PATIENCE_MS };
  const tile = { data: new Uint8Array([4, 2]).buffer };

  test("is opened again after a failure", async () => {
    let opened = 0;
    const open: OpenArchive = () => {
      const isBroken = ++opened === 1;
      return Promise.resolve({ getZxy: () => (isBroken ? Promise.reject(new Error("HTTP 503")) : Promise.resolve(tile)) });
    };
    const load = overtureTiles(settings, "test", "buildings", open);
    await expect(load(PLACE)).rejects.toThrow("503");
    expect(await load(PLACE)).toEqual(new Uint8Array([4, 2]));
    await load(PLACE);
    expect(opened).toBe(2);
  });

  test("isn't waited for without end", async () => {
    const load = overtureTiles(settings, "test", "buildings", () => Promise.resolve({ getZxy: () => never() }));
    await expect(load(PLACE)).rejects.toThrow("took longer");
  });
});

describe("the map of trees", () => {
  const treesWith = (open: OpenCanopy, area = AREA) => new Canopy(config, new DiskCache(folder), open).treesIn(area);

  test("has no sheets over open sea, and that means no trees", async () => {
    const trees = await treesWith(() => Promise.resolve(undefined));
    expect(new TreeSurvey(new Uint8Array(trees).buffer).count).toBe(0);
  });

  test("is read as finely up north as anywhere else", async () => {
    const widthsAt = async (lat: number, size: number) => {
      const widths: number[] = [];
      await treesWith((_, leastWidth) => Promise.resolve(void widths.push(leastWidth)), { lat, lon: 18.95, size });
      return Math.max(...widths);
    };
    expect(await widthsAt(42, 1000)).toBeCloseTo(23_270, -3);
    expect((await widthsAt(69.65, 1000)) / (await widthsAt(42.1, 1000))).toBeCloseTo(0.47, 1);
    expect((await widthsAt(42.2, 10_000)) / (await widthsAt(42.2, 1000))).toBeCloseTo(0.5, 2);
  });
});
