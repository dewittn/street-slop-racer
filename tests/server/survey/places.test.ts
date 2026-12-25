import { describe, expect, test } from "bun:test";
import { groupOf, type KnownPlace, type PlaceGroup } from "../../../server/survey/places";
import { addPlaces } from "../../../server/survey/place-facts";
import type { Tags } from "../../../src/world/osm";
import { labelOf } from "../../../src/world/building-kind";
import { AREA, square } from "../../flat-world";

const place = (theme: string, category: string, extra = {}) => ({ taxonomy: `{"primary":"x","hierarchy":["${theme}","x"]}`, basic_category: category, confidence: 0.9, ...extra });
const spot = (x: number, z: number) => square(1, {}, { x, z }, 1).geometry[0];
const many = (group: PlaceGroup, x: number, z: number, count = 1): KnownPlace[] => Array.from({ length: count }, () => ({ ...spot(x, z), group }));
const elsewhere = many("storefront", 400, 400, 40);
const tagsAfter = (tags: Tags, places: KnownPlace[]) => addPlaces(AREA, [square(1, { building: "yes", ...tags }, { x: 0, z: 0 }, 20)], [...places, ...elsewhere])[0].tags ?? {};

describe("places", () => {
  test("belong to a group by category, or else by theme", () => {
    expect(groupOf(place("food_and_drink", "ramen_bar"))).toBe("storefront");
    expect(groupOf(place("services_and_business", "bank_or_credit_union"))).toBe("storefront");
    expect(groupOf(place("services_and_business", "attorney_or_law_firm"))).toBe("office");
    expect(groupOf(place("cultural_and_historic", "buddhist_place_of_worship"))).toBe("worship");
  });

  test("don't count when they are doubtful, closed or outdoors", () => {
    expect(groupOf(place("shopping", "shopping", { confidence: 0.3 }))).toBeUndefined();
    expect(groupOf(place("shopping", "shopping", { operating_status: "permanently_closed" }))).toBeUndefined();
    expect(groupOf(place("food_and_drink", "food_truck_stand"))).toBeUndefined();
    expect(groupOf(place("sports_and_recreation", "park"))).toBeUndefined();
  });
});

describe("what places say about a building", () => {
  test("a shop inside or just outside its wall gives it a shop front, and no shop means none", () => {
    expect(labelOf(tagsAfter({}, many("storefront", 10, 10))).hasShops).toBe(true);
    expect(labelOf(tagsAfter({}, many("storefront", 10, -5))).hasShops).toBe(true);
    expect(labelOf(tagsAfter({}, many("storefront", 10, -30))).hasShops).toBe(false);
  });

  test("a church is a church, but not when it rents a room in an office", () => {
    expect(labelOf(tagsAfter({}, many("worship", 10, 10))).kind).toBe("church");
    expect(labelOf(tagsAfter({}, [...many("worship", 10, 10), ...many("office", 10, 10, 5)])).district).toBe("commercial");
  });

  test("a use from the building survey stays", () => {
    expect(tagsAfter({ "building:use": "Religious" }, many("office", 10, 10, 5))["building:use"]).toBe("Religious");
  });

  test("where hardly any place is known, shops are left to be guessed", () => {
    const [building] = addPlaces(AREA, [square(1, { building: "yes" }, { x: 0, z: 0 }, 20)], many("storefront", 10, 10));
    expect(labelOf(building.tags ?? {}).hasShops).toBeUndefined();
  });
});
