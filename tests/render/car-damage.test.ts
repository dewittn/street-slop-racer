import { describe, expect, test } from "bun:test";
import { createRandom } from "../../src/geo/random";
import { bodySpecFor } from "../../src/render/race/car-shape/body-spec";
import { hasPanel, type PanelName } from "../../src/render/race/car-shape/panels";
import { CarDamage, lossesFor, onOutline, type Blow } from "../../src/render/race/cars/car-damage";

const { wheel } = bodySpecFor("comet");
const outline = { halfWidth: 0.95, front: -2.2, rear: 2.2 };
const places = new Map<PanelName, { center: { x: number; z: number } }>([
  ["bonnet", { center: { x: 0, z: -1.4 } }],
  ["frontBumper", { center: { x: 0, z: -2.1 } }],
  ["rightDoor", { center: { x: 0.9, z: 0 } }],
  ["leftDoor", { center: { x: -0.9, z: 0 } }],
  ["rearBumper", { center: { x: 0, z: 2.1 } }],
  ["bootLid", { center: { x: 0, z: 1.7 } }],
]);
const headOn: Blow = { at: { x: 0.3, z: -2.2 }, push: { x: 0, z: 1 }, severity: 1, isWreck: true };

describe("what a blow tears off", () => {
  test("a wreck always loses the three nearest panels and the nearest wheel", () => {
    for (let seed = 1; seed < 30; seed++) {
      const { panels, wheels } = lossesFor(headOn, new CarDamage(), places, wheel, createRandom(seed));
      expect(panels).toEqual(expect.arrayContaining(["frontBumper", "bonnet", "rightDoor"]));
      expect(wheels).toContain(0);
      expect(wheels.length).toBeLessThan(4);
    }
  });

  test("a shove dents a traffic car and tears nothing off", () => {
    const shove = { ...headOn, severity: 0.2, isWreck: false };
    const damage = new CarDamage();
    expect(lossesFor(shove, damage, places, wheel, createRandom(3))).toEqual({ panels: [], wheels: [] });
    damage.dentBy(shove, outline);
    expect(damage.dent.w).toBeGreaterThan(0);
    expect(damage.dent.w).toBeLessThan(0.2);
  });

  test("a second blow never takes the same part again", () => {
    const damage = new CarDamage();
    const first = lossesFor(headOn, damage, places, wheel, createRandom(5));
    damage.lose(first);
    const second = lossesFor(headOn, damage, places, wheel, createRandom(6));
    expect(second.panels.filter((name) => first.panels.includes(name))).toEqual([]);
    expect(second.wheels.filter((index) => first.wheels.includes(index))).toEqual([]);
  });
});

describe("the state of a car", () => {
  test("a new car is whole", () => {
    const damage = new CarDamage();
    expect(damage.isWhole).toBe(true);
    expect(damage.dent.toArray()).toEqual([0, 0, 0, 0]);
  });

  test("a repaired car is whole again and gives up its loose parts", () => {
    const damage = new CarDamage();
    damage.dentBy(headOn, outline);
    damage.lose({ panels: ["bonnet"], wheels: [0] });
    expect(hasPanel(damage.gone, "bonnet")).toBe(true);
    expect(damage.hasWheel(0)).toBe(false);
    expect(damage.sagPitch).toBeLessThan(0);
    damage.repair();
    expect(damage.isWhole).toBe(true);
    expect(damage.hasWheel(0)).toBe(true);
    expect([damage.sagPitch, damage.sagLean, damage.version]).toEqual([0, 0, 1]);
  });

  test("a worn car shows all it has been through, and only a wreck writes it off", () => {
    const damage = new CarDamage();
    const bump = { ...headOn, severity: 0.2, isWreck: false };
    damage.dentBy({ ...bump, wear: 0.2 }, outline);
    const before = damage.dent.w;
    damage.dentBy({ ...bump, wear: 0.8 }, outline);
    expect(damage.dent.w).toBeGreaterThan(before);
    expect(damage).toMatchObject({ wear: 0.8, glass: 0.8, isTotal: false });
    expect(lossesFor({ ...bump, severity: 0.9, wear: 0.9 }, damage, places, wheel, createRandom(3)).wheels).toEqual([]);
    damage.dentBy(headOn, outline);
    expect(damage.isTotal).toBe(true);
    damage.repair();
    expect(damage).toMatchObject({ wear: 0, isTotal: false, isWhole: true });
  });

  test("a lighter blow leaves a deeper dent as it is", () => {
    const damage = new CarDamage();
    damage.dentBy(headOn, outline);
    const before = damage.dent.toArray();
    damage.dentBy({ ...headOn, at: { x: 0, z: 2.2 }, severity: 0.3, isWreck: false }, outline);
    expect(damage.dent.toArray()).toEqual(before);
  });
});

test("the dent starts on the outline, on the side that was hit", () => {
  expect(onOutline({ at: { x: 0.2, z: -1 }, push: { x: 0, z: 1 } }, outline)).toEqual({ x: 0.2, z: -2.2 });
  expect(onOutline({ at: { x: 3, z: 0.5 }, push: { x: -1, z: 0 } }, outline)).toEqual({ x: 0.95, z: 0.5 });
});
