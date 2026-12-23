import { describe, expect, test } from "bun:test";
import settings from "../../config/road-grades.json";
import type { City } from "../../src/world/city";
import type { OsmWay } from "../../src/world/osm";
import { flatCity, way } from "../flat-world";

const SHORT_M = 6;
const BANK_FROM_M = 12;
const HIGHWAY = straight(1, { highway: "motorway", lanes: "4" }, 0);
const STREET = straight(2, { highway: "residential" }, 20);
const unevenBank = (x: number, z: number) => (Math.abs(z) < BANK_FROM_M ? 0 : 3.5 + Math.sin(x / 7) * 1.5);

describe("a highway through a small cutting with uneven banks and a street above it", () => {
  const city = flatCity([HIGHWAY, STREET], [], unevenBank);

  test("has no short, free-standing walls", () => {
    expect(wallLengths(city).filter((length) => length < SHORT_M)).toEqual([]);
  });

  test("has land that slopes down to the road at its edge", () => {
    const [{ halfWidth }] = city.network.edges;
    const { shelfM } = settings.slopes;
    for (let x = -300; x <= 300; x += 3.7) {
      const road = city.ground.heightAt(x, 0, 0);
      for (const side of [-1, 1]) expect(city.ground.terrain.at(x, side * (halfWidth + shelfM))).toBeLessThan(road + 0.5);
    }
  });
});

test("a street beside a cutting keeps its own ground, up to the edge of the road below", () => {
  const cutting = (_: number, z: number) => (Math.abs(z) < BANK_FROM_M ? 0 : 6);
  const { ground, network } = flatCity([HIGHWAY, STREET], [], cutting);
  const [{ halfWidth }, street] = network.edges;
  for (let x = -300; x <= 300; x += 3.7) {
    const middle = ground.terrain.at(x, 20);
    expect(middle).toBeGreaterThan(4);
    expect(ground.terrain.at(x, 20 - street.halfWidth)).toBeGreaterThan(middle - 0.6);
    expect(ground.terrain.at(x, halfWidth - 1.5)).toBeLessThan(ground.heightAt(x, 0, 0));
  }
});

function wallLengths({ barriers }: City): number[] {
  const lengths: number[] = [];
  for (const { posts } of barriers.runs) {
    let isOpen = true;
    posts.forEach(({ x, z, bank }, i) => {
      if (bank > 0 && isOpen) lengths.push(0);
      else if (bank > 0) lengths[lengths.length - 1] += Math.hypot(x - posts[i - 1].x, z - posts[i - 1].z);
      isOpen = bank === 0;
    });
  }
  return lengths;
}

function straight(id: number, tags: OsmWay["tags"] & {}, z: number): OsmWay {
  return way(id, tags, [{ x: -450, z, node: id * 10 }, { x: 450, z, node: id * 10 + 1 }]);
}
