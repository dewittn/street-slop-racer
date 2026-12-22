import { expect, test } from "bun:test";
import settings from "../../config/buildings.json";
import { groundDesignsFor, isShopFront, planBuilding } from "../../src/render/world/building-plan";
import { look } from "../../src/render/world/look";
import type { BuildingKind } from "../../src/world/building-kind";
import type { PlacedBuilding } from "../../src/world/city";

const SIDE_STREET = 1;
const { regions } = look;

function placed(values: Partial<PlacedBuilding>): PlacedBuilding {
  const ring = [{ x: 0, z: 0 }, { x: 20, z: 0 }, { x: 20, z: 20 }, { x: 0, z: 20 }];
  const base = { id: 7, kind: "apartments", ring, holes: [], center: { x: 10, z: 10 }, height: 12, raisedBy: 0, tint: "#998877", hasPitchedRoof: false };
  return { ...base, floorY: 0, baseY: -1, topY: 12, ...values } as PlacedBuilding;
}

test("every kind of building has a look in every region", () => {
  for (const region of Object.values(regions)) {
    for (const kind of Object.keys(settings.kinds) as BuildingKind[]) expect(planBuilding(placed({ kind }), region).windows).toBeTruthy();
  }
});

test("homes never get warehouse, office or glass windows", () => {
  const work = ["warehouse", "ribbon", "grid", "curtain", "curtain-fins"];
  for (const region of Object.values(regions)) {
    for (const kind of ["house", "rowhouse", "apartments", "highrise"] as BuildingKind[]) {
      for (let id = 1; id < 40; id++) expect(work).not.toContain(planBuilding(placed({ id, kind }), region).windows);
    }
  }
});

test("shop fronts line the side streets of shopping districts only", () => {
  const fronts = (district?: PlacedBuilding["district"]) => groundDesignsFor(planBuilding(placed({ district }), regions.elsewhere), 4, SIDE_STREET);
  expect(fronts("retail").every(isShopFront)).toBe(true);
  expect(fronts("homes").some(isShopFront)).toBe(false);
});
