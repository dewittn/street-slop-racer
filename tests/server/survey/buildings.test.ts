import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import settings from "../../../config/services.json";
import { DiskCache } from "../../../server/disk-cache";
import { joinParts, type SurveyedBuilding } from "../../../server/survey/building-parts";
import { mapIdOf, tagsOf } from "../../../server/survey/building-tags";
import { BuildingUses } from "../../../server/survey/building-uses";
import { addUses, mergeBuildings } from "../../../server/survey/survey-buildings";
import { toTilePosition } from "../../../src/geo/projection";
import type { Tags } from "../../../src/world/osm";
import { AREA, square } from "../../flat-world";

function surveyed(id: number, tags: Tags, x: number, size = 20, extra: Partial<SurveyedBuilding> = {}): SurveyedBuilding {
  return { element: square(id, { building: "yes", ...tags }, { x, z: 0 }, size), mapId: id, key: String(id), hasParts: false, ...extra };
}

describe("facts from the building survey", () => {
  test("become the tags the map uses", () => {
    const facts = { class: "apartments", height: 21.4, num_floors: 6, roof_shape: "hipped", min_height: 0 };
    expect(tagsOf(facts)).toEqual({ building: "apartments", height: "21.4", "building:levels": "6", "roof:shape": "hipped" });
    expect(tagsOf({ subtype: "religious" }).building).toBe("church");
    expect(tagsOf({}).building).toBe("yes");
  });

  test("name the building they belong to on the map", () => {
    expect(mapIdOf({ sources: '[{"dataset":"OpenStreetMap","record_id":"w214755656@1"}]' })).toBe(214755656);
    expect(mapIdOf({ sources: '[{"dataset":"Microsoft ML Buildings"}]' })).toBeUndefined();
  });
});

describe("merging the survey with the map", () => {
  test("adds what the map leaves out and keeps what it says", () => {
    const mapped = [square(1, { building: "yes" }, { x: 0, z: 0 }, 20), square(2, { building: "church", height: "30" }, { x: 60, z: 0 }, 20)];
    const merged = mergeBuildings(AREA, 0, mapped, [surveyed(1, { height: "8", building: "house" }, 0), surveyed(2, { height: "12", building: "school" }, 60)]);
    expect(merged.map(({ tags }) => tags)).toEqual([{ building: "house", height: "8" }, { building: "church", height: "30" }]);
  });

  test("adds unmapped buildings only where nothing stands and inside the area", () => {
    const mapped = [square(1, { building: "yes" }, { x: 0, z: 0 }, 20)];
    const unknown = { mapId: undefined };
    const merged = mergeBuildings(AREA, 0, mapped, [surveyed(7, {}, 4, 10, unknown), surveyed(8, {}, 100, 10, unknown), surveyed(9, {}, 700, 10, unknown)]);
    expect(merged.map(({ id }) => id)).toEqual([1, 8]);
    expect(mergeBuildings(AREA, 300, [], [surveyed(9, {}, 700, 10, unknown), surveyed(10, {}, 900, 10, unknown)]).map(({ id }) => id)).toEqual([9]);
  });

  test("a building cut in two by a tile edge stays whole, with its own height", () => {
    const mapped = [square(1, { building: "yes", height: "109.8" }, { x: 0, z: 0 }, 20)];
    const merged = mergeBuildings(AREA, 0, mapped, [surveyed(1, { height: "9.9" }, 0, 10), surveyed(1, { height: "9.9" }, 10, 10)]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ geometry: mapped[0].geometry, tags: { height: "109.8" } });
  });

  test("parts keep their own sizes and take the rest from the map", () => {
    const mapped = [square(1, { building: "hotel", name: "Grand", height: "50" }, { x: 0, z: 0 }, 20)];
    const isPart = { "building:part": "yes" };
    const merged = mergeBuildings(AREA, 0, mapped, [surveyed(1, { height: "12", ...isPart }, 0), surveyed(1, isPart, 0, 10)]);
    expect(merged.map(({ tags }) => tags)).toEqual([
      { building: "hotel", name: "Grand", height: "12", ...isPart },
      { building: "hotel", name: "Grand", height: "50", ...isPart },
    ]);
  });

  test("a building site stays a building site", () => {
    const mapped = [square(1, { building: "construction" }, { x: 0, z: 0 }, 20)];
    const merged = mergeBuildings(AREA, 0, mapped, [surveyed(1, { building: "office", height: "80" }, 0), surveyed(1, { building: "office" }, 0, 10)]);
    expect(merged).toEqual(mapped);
  });

  test("a use belongs to the building it lies in", () => {
    const [home, shop] = [square(1, { building: "yes" }, { x: 0, z: 0 }, 20), square(2, { building: "yes" }, { x: 60, z: 0 }, 20)];
    const inside = square(3, {}, { x: 70, z: 10 }, 1).geometry[0];
    expect(addUses(AREA, [home, shop], [{ ...inside, use: "Retail Trade" }]).map(({ tags }) => tags?.["survey:use"])).toEqual([undefined, "Retail Trade"]);
  });
});

describe("buildings made of parts", () => {
  const part = (id: number, size: number, tags: Tags) => surveyed(id, tags, 0, size, { partOf: "1" });

  test("are replaced by their parts when those reach the ground", () => {
    const joined = joinParts([surveyed(1, { height: "90", building: "office" }, 0, 20, { hasParts: true })], [part(5, 20, { height: "12" }), part(6, 10, { height: "90", min_height: "12" })]);
    expect(joined.map(({ element }) => element.tags?.height)).toEqual(["12", "90"]);
    expect(joined.every(({ element }) => element.tags?.building === "office")).toBe(true);
    expect(new Set(joined.map(({ element }) => element.id)).size).toBe(2);
  });

  test("are there once when a tile edge cuts the outline", () => {
    const half = (x: number) => surveyed(1, { height: "90" }, x, 10, { hasParts: true });
    expect(joinParts([half(0), half(10)], [part(5, 20, { height: "12" }), part(6, 10, { height: "90", min_height: "12" })])).toHaveLength(2);
  });

  test("keep a lower outline when only the top is drawn in parts", () => {
    const joined = joinParts([surveyed(1, { height: "90" }, 0, 20, { hasParts: true })], [part(6, 10, { height: "90", min_height: "30" })]);
    expect(joined.map(({ element }) => element.tags?.height)).toEqual(["30", "90"]);
  });
});

describe("building uses", () => {
  let folder: string;
  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), "building-uses-"));
  });
  afterAll(() => rm(folder, { recursive: true }));

  test("come page by page and are asked for once", async () => {
    let requests = 0;
    const rules = { ...settings.buildingUses, pageSize: 1 };
    const { lat, lon } = AREA;
    const request = (async (address: string) => {
      requests++;
      const offset = Number(new URL(address).searchParams.get("resultOffset"));
      const feature = { attributes: { PRIM_OCC: offset === 0 ? "Religious" : "Unclassified" }, centroid: { x: lon, y: lat } };
      return Response.json({ features: [feature], exceededTransferLimit: offset === 0 });
    }) as unknown as typeof fetch;
    const uses = new BuildingUses(rules, "test", new DiskCache(folder), request);
    const { x, y } = toTilePosition(AREA, rules.zoom);
    expect(Math.floor(x) + Math.floor(y)).toBeGreaterThan(0);
    const small = { ...AREA, size: 10 };
    expect(await uses.load(small)).toContainEqual({ lat, lon, use: "Religious" });
    const asked = requests;
    await uses.load(small);
    expect(requests).toBe(asked);
    expect(uses.covers("us") && !uses.covers("fr")).toBe(true);
  });
});
