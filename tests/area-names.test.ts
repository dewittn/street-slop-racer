import { describe, expect, test } from "bun:test";
import { AreaBook } from "../src/course/area-book";
import { CourseStore } from "../src/course/course-store";
import { RushScores } from "../src/course/rush-scores";
import { AreaNamer } from "../src/ui/map/area-namer";
import { mainStreetsOf, pickAreaName, searchedName } from "../src/ui/map/area-names";
import { buildRoadNetwork } from "../src/world/road-network";
import { AREA, crossroads } from "./flat-world";
import { MemoryStorage } from "./memory-storage";

const network = buildRoadNetwork(crossroads(), AREA);
const placeAt = (name: string, lat = AREA.lat) => ({ name, lat, lon: AREA.lon });

describe("the place someone searched for", () => {
  test("names the area by its first part", () => {
    expect(searchedName(placeAt("Lombard Street, San Francisco, California"), AREA)).toBe("Lombard Street");
    expect(searchedName(placeAt("Monaco"), AREA)).toBe("Monaco");
  });

  test("keeps the street with a house number", () => {
    expect(searchedName(placeAt("1600, Pennsylvania Avenue NW, Washington"), AREA)).toBe("1600 Pennsylvania Avenue NW");
    expect(searchedName(placeAt("12b, Baker Street, London"), AREA)).toBe("12b Baker Street");
  });

  test("doesn't count once the square has moved away from it", () => {
    expect(searchedName(placeAt("Lombard Street", AREA.lat + 0.01), AREA)).toBeUndefined();
    expect(searchedName(undefined, AREA)).toBeUndefined();
  });
});

test("the main streets are the big, long ones", () => {
  expect(mainStreetsOf(network)).toBe("North St and West St");
  expect(mainStreetsOf(buildRoadNetwork({ elements: [] }, AREA))).toBeUndefined();
});

describe("picking a name", () => {
  test("takes the best one that no other area has", () => {
    expect(pickAreaName([undefined, "Dumbo", "Front St"], [])).toBe("Dumbo");
    expect(pickAreaName(["Dumbo", "Front St"], ["Dumbo"])).toBe("Front St");
  });

  test("adds a number when they are all taken", () => {
    expect(pickAreaName(["Dumbo"], ["Dumbo"])).toBe("Dumbo 2");
    expect(pickAreaName(["Dumbo", undefined], ["Dumbo", "Dumbo 2"])).toBe("Dumbo 3");
  });

  test("has nothing to say without candidates", () => {
    expect(pickAreaName([undefined, ""], [])).toBeUndefined();
  });
});

describe("naming areas as they are used", () => {
  function setUp(loadAreaName: () => Promise<string | undefined>) {
    const storage = new MemoryStorage();
    const areas = new AreaBook(storage, { courses: new CourseStore(storage), rushScores: new RushScores(storage) });
    const problems: string[] = [];
    let named = 0;
    const namer = new AreaNamer({ api: { loadAreaName }, areas, onNamed: () => named++, onProblem: (problem) => problems.push(problem) });
    areas.remember(AREA);
    return { areas, namer, problems, storage, namedTimes: () => named };
  }

  test("the search comes first, then the place on the map, then the streets", async () => {
    const searched = setUp(async () => "Old Town");
    await searched.namer.nameOpened({ area: AREA, network }, placeAt("Lombard Street, San Francisco"));
    expect(searched.areas.names).toEqual(["Lombard Street"]);

    const local = setUp(async () => "Old Town");
    await local.namer.nameOpened({ area: AREA, network }, undefined);
    expect(local.areas.names).toEqual(["Old Town"]);

    const offline = setUp(() => Promise.reject(new Error("offline")));
    await offline.namer.nameOpened({ area: AREA, network }, undefined);
    expect(offline.areas.names).toEqual(["North St and West St"]);
  });

  test("a name someone gave the area is left alone, even while the default is on its way", async () => {
    const { areas, namer, namedTimes } = setUp(async () => "Old Town");
    const naming = namer.nameOpened({ area: AREA, network }, undefined);
    areas.name(AREA, "Home");
    await naming;
    expect(areas.names).toEqual(["Home"]);
    expect(namedTimes()).toBe(0);
  });

  test("areas in the list are asked about once", async () => {
    let asked = 0;
    const { areas, namer } = setUp(async () => { asked++; return undefined; });
    await namer.nameListed(areas.groups());
    await namer.nameListed(areas.groups());
    expect(asked).toBe(1);
  });

  test("says so when the name can't be stored", async () => {
    const { namer, problems, storage } = setUp(async () => "Old Town");
    storage.isFull = true;
    await namer.nameOpened({ area: AREA, network }, undefined);
    expect(problems[0]).toContain("wasn't saved");
  });
});
