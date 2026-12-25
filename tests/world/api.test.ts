import { afterEach, describe, expect, test } from "bun:test";
import { WorldApi } from "../../src/world/api";
import { packHeights } from "../../src/world/height-code";
import { AREA } from "../flat-world";

const realFetch = globalThis.fetch;
const EVERYTHING = ["buildings", "uses", "places"];
let asked: string[] = [];

function serve(answer: (path: string, surveys: string | null) => Response): WorldApi {
  asked = [];
  globalThis.fetch = ((address: string) => {
    const { pathname, searchParams } = new URL(address, "http://game");
    asked.push(pathname + (searchParams.has("surveys") ? `:${searchParams.get("surveys")}` : ""));
    return Promise.resolve(answer(pathname, searchParams.get("surveys")));
  }) as unknown as typeof fetch;
  return new WorldApi();
}

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("the scenery of a race", () => {
  const sceneryWith = (surveyed: string[]) => serve((_, surveys) => Response.json({ elements: [], surveyed: surveys === null ? surveyed : surveys.split(",") }));

  test("is reused when it was made from the same surveys", async () => {
    const api = sceneryWith(EVERYTHING);
    await api.loadScenery(AREA);
    await api.loadScenery(AREA, ["buildings", "uses", "places", "trees"]);
    expect(asked).toEqual(["/api/scenery"]);
  });

  test("is asked for again when the host's city was made from others", async () => {
    const api = sceneryWith(EVERYTHING);
    await api.loadScenery(AREA);
    expect((await api.loadScenery(AREA, ["uses", "trees"])).surveyed).toEqual(["uses"]);
    expect(asked).toEqual(["/api/scenery", "/api/scenery:uses"]);
  });

  test("gets another chance when a survey was missing", async () => {
    const api = sceneryWith(["uses"]);
    await api.loadScenery(AREA);
    await api.loadScenery(AREA);
    expect(asked).toHaveLength(2);
  });
});

describe("the trees of a race", () => {
  const withoutTrees = () => serve((path) => (path === "/api/trees" ? new Response("{}", { status: 504 }) : new Response(new Uint8Array(4))));

  test("may be guessed when you drive alone", async () => {
    expect((await withoutTrees().loadSurvey(AREA)).trees).toBeUndefined();
  });

  test("must be there when the host has them", async () => {
    await expect(withoutTrees().loadSurvey(AREA, ["trees"])).rejects.toThrow("504");
  });

  test("aren't asked for when the host has none", async () => {
    expect((await withoutTrees().loadSurvey(AREA, ["buildings"])).trees).toBeUndefined();
    expect(asked).toEqual(["/api/greenness"]);
  });
});

describe("the ground of a race", () => {
  const shape = { cells: 2, cellSize: 5, half: 2.5 };
  const groundWith = (isSurveyed: boolean) =>
    serve((_, surveys) => {
      const grid = { shape, base: 0, isFine: true, isSurveyed: surveys === null ? isSurveyed : surveys === "ground" };
      return new Response(packHeights(Float32Array.from([1, 2, 3, 4]), shape.cells), { headers: { "X-Grid": JSON.stringify(grid) } });
    });

  test("is reused when the host's city stands on the same", async () => {
    const api = groundWith(true);
    expect([...(await api.loadTerrain(AREA)).elevations]).toEqual([1, 2, 3, 4]);
    await api.loadTerrain(AREA, ["trees", "ground"]);
    expect(asked).toEqual(["/api/terrain"]);
  });

  test("is the plain one for a host or an old replay without the survey", async () => {
    const api = groundWith(true);
    await api.loadTerrain(AREA);
    expect((await api.loadTerrain(AREA, ["trees"])).isSurveyed).toBe(false);
    expect(asked).toEqual(["/api/terrain", "/api/terrain:"]);
  });

  test("gets another chance when the survey was missing", async () => {
    const api = groundWith(false);
    await api.loadTerrain(AREA);
    expect((await api.loadTerrain(AREA, ["ground"])).isSurveyed).toBe(true);
    await api.loadTerrain(AREA);
    expect(asked).toEqual(["/api/terrain", "/api/terrain:ground", "/api/terrain"]);
  });
});
