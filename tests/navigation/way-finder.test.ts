import { describe, expect, test } from "bun:test";
import type { Point } from "../../src/geo/projection";
import { WayFinder } from "../../src/navigation/way-finder";
import type { City } from "../../src/world/city";
import { cityOfBlocks } from "../flat-blocks";
import { way } from "../flat-world";

const NORTH = 0;
const NONE = new Set<number>();
const plain = cityOfBlocks();

function carAt(city: City, x: number, z: number, heading: number) {
  return { x, z, heading, y: city.ground.heightAt(x, z, Infinity) };
}

function wayTo(city: City, car: ReturnType<typeof carAt>, goal: Point, closed: ReadonlySet<number> = NONE) {
  const finder = new WayFinder(city, closed);
  return finder.find(car, finder.streetNear(goal, car)!);
}

const edgesNamed = ({ network }: City, name: string) => network.edges.filter((edge) => edge.name === name).map(({ id }) => id);

describe("the best way", () => {
  test("starts at the car, ends at the goal and follows streets", () => {
    const line = wayTo(plain, carAt(plain, 0, 50, NORTH), { x: 150, z: -100 })!;
    expect(line.points[0].z).toBeCloseTo(50, 0);
    expect(line.at(line.length)).toMatchObject({ x: expect.closeTo(150, 0), z: expect.closeTo(-100, 0) });
    expect(line.length).toBeGreaterThan(270);
    expect(line.length).toBeLessThan(302);
  });

  test("goes round the block rather than turning back on the spot", () => {
    const goal = { x: 100, z: 150 };
    const ahead = wayTo(plain, carAt(plain, 0, 50, NORTH), goal)!;
    expect(ahead.at(20).z).toBeCloseTo(30, 0);
    expect(ahead.length).toBeCloseTo(300, 0);
    expect(wayTo(plain, carAt(plain, 0, 50, Math.PI), goal)!.length).toBeCloseTo(200, 0);
  });

  test("keeps out of closed streets", () => {
    const closed = new Set(edgesNamed(plain, "Row 2"));
    const line = wayTo(plain, carAt(plain, -200, 50, NORTH), { x: 200, z: 50 }, closed)!;
    expect(line.points.some(({ x, z }) => Math.abs(z) < 1 && Math.abs(x) > 5 && Math.abs(x) < 95)).toBe(false);
  });

  test("prefers going with a one-way street", () => {
    const oneWay = cityOfBlocks((name) => (name === "Row 2" ? { oneway: "yes" } : undefined));
    const usesRow2 = (city: City, fromX: number) =>
      wayTo(city, carAt(city, fromX, 50, NORTH), { x: -fromX, z: -50 })!.points.some(({ x, z }) => Math.abs(z) < 1 && Math.abs(x) < 95);
    expect([usesRow2(oneWay, -200), usesRow2(oneWay, 200), usesRow2(plain, 200)]).toEqual([true, false, true]);
  });

  test("doesn't exist where every street is closed", () => {
    const finder = new WayFinder(plain, new Set(plain.network.edges.map(({ id }) => id)));
    const car = carAt(plain, 0, 50, NORTH);
    expect(finder.streetNear({ x: 0, z: 0 }, car)).toBeUndefined();
    expect(finder.find(car, { x: 0, z: 0, edgeId: 0, s: 0 })).toBeUndefined();
  });
});

describe("a spot on the map", () => {
  const island = way(99, { highway: "residential", name: "Island Road" }, [{ x: 330, z: 0, node: 901 }, { x: 330, z: 80, node: 902 }]);
  const city = cityOfBlocks(undefined, [island]);
  const car = carAt(city, 0, 50, NORTH);
  const finder = new WayFinder(city, new Set(edgesNamed(city, "Column 3")));

  test("means the nearest open street", () => {
    expect(finder.streetNear({ x: 60, z: -92 }, car)).toMatchObject({ name: "Row 1", x: expect.closeTo(60, 0), z: expect.closeTo(-100, 0) });
    expect(finder.streetNear({ x: 96, z: -60 }, car)?.name).not.toBe("Column 3");
  });

  test("never means a street the car can't get to", () => {
    expect(finder.streetNear({ x: 325, z: 40 }, car)?.name).toBe("Column 4");
  });

  test("means nothing far away from every street", () => {
    expect(finder.streetNear({ x: 5000, z: 5000 }, car)).toBeUndefined();
  });
});
