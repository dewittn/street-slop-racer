import { describe, expect, test } from "bun:test";
import type { Point } from "../../src/geo/projection";
import { crossStreetsAhead } from "../../src/world/cross-streets";
import { buildRoadNetwork, type RoadNetwork } from "../../src/world/road-network";
import { AREA, way } from "../flat-world";

const NODES: Record<number, Point> = {
  1: { x: 0, z: 400 },
  2: { x: 0, z: 200 },
  3: { x: 0, z: 100 },
  4: { x: 0, z: 0 },
  5: { x: 0, z: -20 },
  6: { x: 0, z: -200 },
  7: { x: -150, z: 200 },
  8: { x: 150, z: 200 },
  9: { x: 150, z: 100 },
  10: { x: -150, z: 0 },
  11: { x: 150, z: -20 },
  12: { x: -150, z: -200 },
  13: { x: 150, z: -200 },
  14: { x: 0, z: -350 },
};

function street(id: number, name: string, nodes: number[]) {
  return way(id, { highway: "residential", ...(name ? { name } : {}) }, nodes.map((node) => ({ ...NODES[node], node })));
}

const network = buildRoadNetwork(
  {
    elements: [
      street(1, "Main Street", [1, 2, 3, 4, 5, 6]),
      street(2, "First Street", [7, 2, 8]),
      street(3, "", [3, 9]),
      street(4, "Wide Avenue", [10, 4]),
      street(5, "Wide Avenue", [5, 11]),
      street(6, "Left Street", [12, 6]),
      street(7, "Right Street", [6, 13]),
      street(8, "Second Avenue", [6, 14]),
    ],
  },
  AREA,
);

function edgeBetween({ edges, nodes }: RoadNetwork, from: number, to: number) {
  const isAt = (id: number, { x, z }: Point) => Math.hypot(nodes[id].x - x, nodes[id].z - z) < 1;
  return edges.find((edge) => isAt(edge.from, NODES[from]) && isAt(edge.to, NODES[to]))!;
}

const ahead = (reachM: number, closed?: Set<number>) => crossStreetsAhead(network, { edge: edgeBetween(network, 1, 2), s: 50, isForward: true }, reachM, closed);

describe("cross streets ahead", () => {
  test("come in the order they are reached, with the side they are on", () => {
    expect(ahead(1000).map(({ name, side }) => [name, side])).toEqual([
      ["First Street", "both"],
      ["Wide Avenue", "both"],
      ["Left Street", "left"],
      ["Right Street", "right"],
      ["Second Avenue", "ahead"],
    ]);
    expect(ahead(1000)[0].metres).toBeCloseTo(150, 0);
    expect(ahead(1000)[0].at.z).toBeCloseTo(200, 0);
  });

  test("know where each side of the street begins, just off the road you are on", () => {
    const [first, wide] = ahead(1000);
    expect(first.kerbs.left!.x).toBeLessThan(-2);
    expect(first.kerbs.right!.x).toBeCloseTo(-first.kerbs.left!.x, 1);
    expect(wide.kerbs.left!.z).toBeCloseTo(0, 0);
    expect(wide.kerbs.right!.z).toBeCloseTo(-20, 0);
    expect(ahead(1000)[2].kerbs.right).toBeUndefined();
  });

  test("stop at the edge of the map, and leave out closed streets", () => {
    expect(ahead(200).map(({ name }) => name)).toEqual(["First Street"]);
    const closed = new Set([edgeBetween(network, 7, 2).id]);
    expect(ahead(200, closed)[0].side).toBe("right");
  });

  test("say when the street you are on gets another name", () => {
    const back = crossStreetsAhead(network, { edge: edgeBetween(network, 6, 14), s: 100, isForward: false }, 110);
    expect(back.map(({ name, side }) => [name, side])).toEqual([
      ["Left Street", "right"],
      ["Right Street", "left"],
      ["Main Street", "ahead"],
    ]);
  });

  test("turning round shows what is behind, with the sides swapped", () => {
    const back = crossStreetsAhead(network, { edge: edgeBetween(network, 5, 6), s: 90, isForward: false }, 400);
    expect(back.map(({ name, side }) => [name, side])).toEqual([
      ["Wide Avenue", "both"],
      ["First Street", "both"],
    ]);
  });

  test("joining a street from the side offers both directions of it", () => {
    const joining = crossStreetsAhead(network, { edge: edgeBetween(network, 7, 2), s: 10, isForward: true }, 200);
    expect(joining.map(({ name, side }) => [name, side])).toEqual([["Main Street", "both"]]);
  });
});
