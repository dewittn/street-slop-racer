import { beforeAll, describe, expect, test } from "bun:test";
import { Sight } from "../../src/replay/sight";
import type { City, Prop } from "../../src/world/city";
import { loadRussianHill } from "../russian-hill";

let city: City;
let sight: Sight;

beforeAll(async () => {
  city = await loadRussianHill();
  sight = new Sight(city);
});

function loneTree(): Prop {
  const isAlone = (tree: Prop) => {
    let near = 0;
    city.props.forEachNear(tree.x, tree.z, 7, () => near++);
    return near === 1 && city.buildings.every(({ ring }) => ring.every(({ x, z }) => Math.hypot(x - tree.x, z - tree.z) > 9));
  };
  const trees: Prop[] = [];
  city.props.forEachNear(0, 0, 500, (prop) => prop.kind === "tree" && trees.push(prop));
  const tree = trees.find(isAlone);
  if (!tree) throw new Error("no lone tree in this area");
  return tree;
}

describe("what a camera can see", () => {
  test("a building hides what is behind it, but not what is above it", () => {
    const wall = city.buildings[0];
    const xs = wall.ring.map(({ x }) => x);
    const zs = wall.ring.map(({ z }) => z);
    const middle = { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
    const outside = Math.max(...xs) + 1;
    const low = wall.topY - 1;
    expect(sight.isClear({ x: outside, y: low, z: middle.z }, { x: Math.min(...xs) - 1, y: low, z: middle.z })).toBe(false);
    expect(sight.isClear({ x: outside, y: wall.topY + 60, z: middle.z }, { ...middle, y: wall.topY + 50 })).toBe(true);
    expect(sight.isOpen({ ...middle, y: low }, 1)).toBe(false);
  });

  test("a tree's leaves and trunk hide a car, the gap under the leaves does not", () => {
    const { x, y, z, scale } = loneTree();
    const across = (height: number, aside: number) => sight.isClear({ x: x - 4, y: y + height, z: z + aside }, { x: x + 4, y: y + height, z: z + aside });
    expect(across(5 * scale, 0.5)).toBe(false);
    expect(across(1.6, 0)).toBe(false);
    expect(across(1.6, 1.2)).toBe(true);
    expect(sight.isOpen({ x, y: y + 5 * scale, z }, 0.5, 1)).toBe(false);
  });

  test("a hill hides what is behind its top", () => {
    const { terrain } = city.ground;
    const [a, b] = [{ x: -400, z: 0 }, { x: 400, z: 0 }].map(({ x, z }) => ({ x, y: terrain.at(x, z) + 1, z }));
    const highest = Math.max(...Array.from({ length: 81 }, (_, i) => terrain.at(-400 + i * 10, 0)));
    expect(highest).toBeGreaterThan(Math.max(a.y, b.y));
    expect(sight.isClear(a, b)).toBe(false);
  });
});
