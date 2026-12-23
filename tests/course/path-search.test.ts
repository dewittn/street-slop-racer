import { beforeAll, describe, expect, test } from "bun:test";
import { findPath, type PathLimits, type Span } from "../../src/course/path-search";
import type { Anchor } from "../../src/course/types";
import { createRandom } from "../../src/geo/random";
import { buildRoadNetwork, type RoadNetwork } from "../../src/world/road-network";
import { AREA, way } from "../flat-world";
import { loadRussianHillNetwork } from "../russian-hill";

const NONE = new Set<number>();

function anchorOn(network: RoadNetwork, edgeId: number, share: number): Anchor {
  const { line } = network.edges[edgeId];
  return { ...line.at(line.length * share), edgeId, s: line.length * share };
}

const lengthOf = (spans: Span[] | undefined) => spans?.reduce((total, { fromS, toS }) => total + Math.abs(toS - fromS), 0);

describe("a search aimed at its target", () => {
  let hill: RoadNetwork;
  beforeAll(async () => {
    hill = await loadRussianHillNetwork();
  });

  test("finds the same way as a search in all directions", () => {
    const random = createRandom(4);
    const limits: PathLimits = { closedEdges: NONE, turnCostM: 70, leaveHeading: 1, dislike: (id) => (hill.edges[id].rank < 3 ? 1.2 : 1) };
    for (let i = 0; i < 60; i++) {
      const [from, to] = [0, 1].map(() => anchorOn(hill, Math.floor(random() * hill.edges.length), random()));
      expect(lengthOf(findPath(hill, from, to, { ...limits, isAimed: true }))).toBeCloseTo(lengthOf(findPath(hill, from, to, limits)) ?? NaN, 6);
    }
  });
});

describe("the wrong way up a highway", () => {
  const [west, middle, east] = [{ x: -200, z: 0, node: 1 }, { x: 0, z: 0, node: 2 }, { x: 200, z: 0, node: 3 }];
  const network = buildRoadNetwork(
    {
      elements: [
        way(1, { highway: "motorway", oneway: "yes" }, [west, middle, east]),
        way(2, { highway: "residential" }, [east, { x: 200, z: 300, node: 4 }, { x: -200, z: 300, node: 5 }, west]),
      ],
    },
    AREA,
  );
  const street = network.edges.findIndex(({ kind }) => kind === "residential");
  const usesHighway = (extra: Partial<PathLimits>) => {
    const spans = findPath(network, anchorOn(network, street, 0.05), anchorOn(network, street, 0.95), { closedEdges: NONE, leaveHeading: -1, ...extra });
    return spans?.some(({ edgeId }) => network.edges[edgeId].isHighway);
  };

  test("costs a little unless the caller asks for more", () => {
    expect(usesHighway({})).toBe(true);
    expect(usesHighway({ wrongWayHighwayFactor: 8 })).toBe(false);
  });
});
