import { describe, expect, test } from "bun:test";
import physics from "../../config/physics.json";
import { segmentsCross } from "../../src/geo/polyline";
import type { Point } from "../../src/geo/projection";
import { collideWithWalls } from "../../src/sim/collision";
import type { City } from "../../src/world/city";
import type { OsmWay } from "../../src/world/osm";
import { flatCity, way } from "../flat-world";

const MOTORWAY = { highway: "motorway", oneway: "yes", lanes: "3" };
const RAMP = { highway: "motorway_link", oneway: "yes" };
const STREET = { highway: "residential" };
const REACH_M = 400;

describe("a highway through open land", () => {
  const city = flatCity([straight(1, MOTORWAY, 0)], []);
  const [{ halfWidth }] = city.network.edges;

  test("has a barrier along both sides", () => {
    for (let x = -REACH_M; x <= REACH_M; x += 10) {
      expect(isShut(city, { x, z: 30 }, { x, z: 0 })).toBe(true);
      expect(isShut(city, { x, z: -30 }, { x, z: 0 })).toBe(true);
    }
  });

  test("leaves its own surface free", () => {
    for (let x = -REACH_M; x <= REACH_M; x += 5) {
      const room = halfWidth - physics.collision.bodyRadius - 0.1;
      for (const z of [-room, 0, room]) expect(touchesWall(city, { x, z })).toBe(false);
    }
  });

  test("stays open next to the edge of the map", () => {
    expect(isShut(city, { x: 490, z: 30 }, { x: 490, z: 0 })).toBe(false);
  });
});

describe("a ramp that joins a highway", () => {
  const joined = { x: 0, z: 0, node: 5 };
  const city = flatCity(
    [
      way(1, MOTORWAY, [{ x: -450, z: 0, node: 1 }, joined, { x: 450, z: 0, node: 2 }]),
      way(2, RAMP, [{ x: -300, z: 60, node: 3 }, { x: -80, z: 9, node: 4 }, joined]),
    ],
    [],
  );

  test("can be driven onto the highway without touching a barrier", () => {
    for (const { line } of city.network.edges) {
      for (let s = 0; s <= line.length; s += 1) expect(touchesWall(city, line.at(s))).toBe(false);
    }
  });

  test("leaves no gap between the ramp and the highway", () => {
    for (let x = -300; x <= 300; x += 3) expect(isShut(city, { x, z: 90 }, { x, z: 0 })).toBe(true);
  });
});

describe("a ramp that comes from a street", () => {
  const joined = { x: 0, z: 0, node: 5 };
  const corner = { x: -400, z: 100, node: 3 };
  const city = flatCity(
    [
      way(1, MOTORWAY, [{ x: -450, z: 0, node: 1 }, joined, { x: 450, z: 0, node: 2 }]),
      way(2, RAMP, [corner, { x: -90, z: 24, node: 4 }, joined]),
      way(3, STREET, [{ x: -400, z: 300, node: 6 }, corner, { x: -400, z: 160, node: 7 }]),
    ],
    [],
  );
  const { id } = city.network.edges.find(({ kind }) => kind === "motorway_link")!;
  const { line, halfWidth } = city.network.edges[id];
  const isShutAt = (s: number) => isShut(city, line.offsetAt(s, halfWidth + 6), line.at(s));

  test("is open at the street end and shut near the highway", () => {
    expect([20, 60, 120, 180].map(isShutAt)).toEqual([false, false, false, false]);
    expect([260, 320, 370].map(isShutAt)).toEqual([true, true, true]);
  });

  test("has a barrier that builds up towards the highway", () => {
    const posts = city.barriers.runs.flatMap(({ posts }) => posts).filter((post) => post.rise < 1);
    const byPlace = posts.map((post) => ({ s: line.nearest(post).s, rise: post.rise })).sort((a, b) => a.s - b.s);
    expect(byPlace.length).toBeGreaterThan(3);
    expect(byPlace[0].rise).toBeLessThan(0.5);
    expect(byPlace.at(-1)!.rise).toBeGreaterThan(byPlace[0].rise + 0.3);
  });
});

describe("a street that crosses a highway at the same level", () => {
  const crossing = { x: 0, z: 0, node: 5 };
  const city = flatCity(
    [
      way(1, MOTORWAY, [{ x: -450, z: 0, node: 1 }, crossing, { x: 450, z: 0, node: 2 }]),
      way(2, STREET, [{ x: 0, z: -200, node: 3 }, crossing, { x: 0, z: 200, node: 4 }]),
    ],
    [],
  );

  test("stays open over its whole width", () => {
    const { halfWidth } = city.network.edges[2];
    for (const x of [-halfWidth, 0, halfWidth]) expect(isShut(city, { x, z: 30 }, { x, z: -30 })).toBe(false);
  });

  test("is the only opening", () => {
    for (const x of [-30, -20, 20, 30]) expect(isShut(city, { x, z: 30 }, { x, z: 0 })).toBe(true);
  });
});

describe("a highway over a street", () => {
  const [west, east] = [{ x: -60, z: 0, node: 3 }, { x: 60, z: 0, node: 4 }];
  const city = flatCity(
    [
      way(1, MOTORWAY, [{ x: -450, z: 0, node: 1 }, west]),
      way(2, { ...MOTORWAY, bridge: "yes", layer: "1" }, [west, { x: 0, z: 0, node: 9 }, east]),
      way(3, MOTORWAY, [east, { x: 450, z: 0, node: 2 }]),
      way(4, STREET, [{ x: 0, z: -200, node: 5 }, { x: 0, z: 200, node: 6 }]),
    ],
    [],
  );
  const { halfWidth } = city.network.edges[0];

  test("leaves the street free, also for a car that drives beside its middle", () => {
    for (let z = -60; z <= 60; z += 1) for (const x of [-2, 0, 2]) expect(touchesWall(city, { x, z })).toBe(false);
  });

  test("has rails without a gap where the pieces of the bridge meet", () => {
    for (let x = -120; x <= 120; x += 1) {
      const y = city.ground.heightAt(x, 0, Infinity);
      expect(touchesWall(city, { x, z: halfWidth - 0.4 }, y)).toBe(true);
      expect(touchesWall(city, { x, z: 0.4 - halfWidth }, y)).toBe(true);
    }
  });

  test("lets nobody drive in below the low end of the bridge", () => {
    const low = city.ground.decks.flatMap(({ line, heights, step }) => heights.map((height, i) => ({ height, x: line.at(i * step).x })));
    const { x } = low.find(({ height, x }) => x < 0 && height > 1.6 && height < 2.6) ?? { x: NaN };
    expect(isShut(city, { x, z: 30 }, { x, z: 0 })).toBe(true);
  });
});

test("carriageways that overlap get one barrier between them", () => {
  const back = way(2, MOTORWAY, [{ x: 450, z: 10, node: 3 }, { x: -450, z: 10, node: 4 }]);
  const city = flatCity([straight(1, MOTORWAY, 0), back], []);
  for (let x = -REACH_M; x <= REACH_M; x += 10) {
    expect(isShut(city, { x, z: 0 }, { x, z: 10 })).toBe(true);
    expect(touchesWall(city, { x, z: 0 })).toBe(false);
    expect(touchesWall(city, { x, z: 10 })).toBe(false);
  }
});

describe("a highway in a trench between two streets", () => {
  const trench = (_: number, z: number) => (Math.abs(z) < 15 ? 0 : 10);
  const beside = [-15, 15].map((z, i) => way(i + 2, STREET, [{ x: -450, z, node: i * 2 + 10 }, { x: 450, z, node: i * 2 + 11 }]));
  const posts = (heightAt?: typeof trench) => flatCity([straight(1, MOTORWAY, 0), ...beside], [], heightAt).barriers.runs.flatMap((run) => run.posts);

  test("has a wall that holds back the land beside it", () => {
    const banks = posts(trench).map(({ bank }) => bank);
    expect(Math.min(...banks)).toBeGreaterThan(1);
  });

  test("has no such wall on open land", () => {
    expect(posts().every(({ bank }) => bank === 0)).toBe(true);
  });
});

test("ordinary streets get no barrier", () => {
  expect(flatCity([straight(1, STREET, 0)], []).barriers.runs).toHaveLength(0);
});

function straight(id: number, tags: OsmWay["tags"] & {}, z: number): OsmWay {
  return way(id, tags, [{ x: -450, z, node: id * 10 }, { x: 450, z, node: id * 10 + 1 }]);
}

function isShut(city: City, from: Point, to: Point, y = 0): boolean {
  const middle = { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 };
  const walls = [...city.walls.near(middle.x, middle.z, Math.hypot(from.x - to.x, from.z - to.z) / 2)];
  return walls.some(({ a, b, minY, maxY }) => minY < y + 0.6 && maxY > y + 0.6 && segmentsCross(from, to, a, b) !== undefined);
}

function touchesWall({ walls }: City, { x, z }: Point, y = 0): boolean {
  return collideWithWalls({ x, z, y, heading: Math.PI / 2, vx: 0, vz: 0, yawRate: 0 }, walls) !== undefined;
}
