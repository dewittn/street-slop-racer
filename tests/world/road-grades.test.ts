import { describe, expect, test } from "bun:test";
import type { City } from "../../src/world/city";
import type { OsmWay, Tags } from "../../src/world/osm";
import { flatCity, way } from "../flat-world";

const MOTORWAY = { highway: "motorway", lanes: "4" };
const STREET = { highway: "residential" };
const BRIDGE = { ...STREET, bridge: "yes", layer: "1" };
const REACH_M = 400;
const BEND_REACH_M = 5;

describe("a highway over bumpy ground", () => {
  const bumps = (x: number) => 0.8 * Math.sin(x / 5);

  test("is smooth enough to stay on at full speed", () => {
    const highway = flatCity([alongX(1, MOTORWAY)], [], bumps);
    const street = flatCity([alongX(1, STREET)], [], bumps);
    expect(sharpestBend(highway)).toBeLessThan(0.002);
    expect(sharpestBend(street)).toBeGreaterThan(sharpestBend(highway) * 3);
  });

  test("still follows a real hill", () => {
    const hill = (x: number) => 20 * Math.exp(-(((x - 200) / 80) ** 2));
    const { ground } = flatCity([alongX(1, MOTORWAY)], [], hill);
    expect(ground.heightAt(200, 0, Infinity)).toBeGreaterThan(18);
    expect(Math.abs(ground.heightAt(-100, 0, Infinity))).toBeLessThan(0.5);
  });
});

test("a highway doesn't climb over the bridge that the height map left on it", () => {
  const leftover = (x: number) => (Math.abs(x) < 9 ? 6 : 0);
  const { ground } = flatCity([alongX(1, MOTORWAY), ...bridgeAlongZ(40)], [], leftover);
  const level = ground.terrain.at(300, 300);
  expect(ground.heightAt(0, 0, level + 2) - level).toBeLessThan(0.6);
});

test("a street runs level onto a bridge whose end stands on the slope of a trench", () => {
  const trench = (_: number, z: number) => -14 * Math.min(1, Math.max(0, (28 - Math.abs(z)) / 14));
  const { ground } = flatCity([alongX(1, MOTORWAY), ...bridgeAlongZ(24)], [], trench);
  const level = ground.terrain.at(300, 300);
  const heights = Array.from({ length: 121 }, (_, i) => ground.heightAt(0, i - 60, Infinity) - level);
  expect(Math.min(...heights)).toBeGreaterThan(-1);
  expect(ground.heightAt(0, 0, 0) - level).toBeLessThan(-13);
});

function alongX(id: number, tags: Tags): OsmWay {
  return way(id, tags, [{ x: -REACH_M, z: 0, node: id * 100 }, { x: REACH_M, z: 0, node: id * 100 + 1 }]);
}

function bridgeAlongZ(reach: number): OsmWay[] {
  const [north, south] = [{ x: 0, z: -reach, node: 4 }, { x: 0, z: reach, node: 5 }];
  return [
    way(2, STREET, [{ x: 0, z: -REACH_M, node: 3 }, north]),
    way(3, BRIDGE, [north, south]),
    way(4, STREET, [south, { x: 0, z: REACH_M, node: 6 }]),
  ];
}

function sharpestBend({ ground }: City): number {
  let sharpest = 0;
  for (let x = -300; x <= 300; x++) {
    const [before, here, after] = [-BEND_REACH_M, 0, BEND_REACH_M].map((metres) => ground.heightAt(x + metres, 0, Infinity));
    sharpest = Math.max(sharpest, (2 * here - before - after) / BEND_REACH_M ** 2);
  }
  return sharpest;
}
