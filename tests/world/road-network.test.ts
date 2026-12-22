import { describe, expect, test } from "bun:test";
import { buildRoadNetwork, clipToSquare, junctionRadius, nearestRoad } from "../../src/world/road-network";
import { AREA, crossroads, way } from "../flat-world";

const across = [{ x: -100, z: 50, node: 20 }, { x: 100, z: 50, node: 21 }];

describe("buildRoadNetwork", () => {
  test("splits streets where they meet", () => {
    const network = buildRoadNetwork(crossroads(), AREA);
    expect(network.edges).toHaveLength(4);
    const junction = network.nodes.find((node) => node.edges.length === 4);
    expect(junction).toMatchObject({ isBoundary: false });
    expect(junctionRadius(network, junction?.id ?? -1)).toBeGreaterThan(5);
  });

  test("cuts streets at the edge of the square", () => {
    const long = way(9, { highway: "residential" }, [{ x: -900, z: 100, node: 30 }, { x: 900, z: 100, node: 31 }]);
    const network = buildRoadNetwork({ elements: [long] }, AREA);
    expect(network.edges[0].line.length).toBeCloseTo(1000, 3);
    expect(network.nodes.every((node) => node.isBoundary)).toBe(true);
  });

  test("leaves out tunnels, private and unknown ways", () => {
    const skipped = [
      way(10, { highway: "primary", tunnel: "yes" }, across),
      way(11, { highway: "residential", access: "no" }, across),
      way(12, { highway: "footway" }, across),
      way(13, { highway: "service", service: "driveway" }, across),
    ];
    expect(buildRoadNetwork({ elements: skipped }, AREA).edges).toHaveLength(0);
  });

  test("reads lanes and direction", () => {
    const oneway = way(14, { highway: "primary", oneway: "-1", lanes: "3" }, across);
    const [edge] = buildRoadNetwork({ elements: [oneway] }, AREA).edges;
    expect(edge).toMatchObject({ isOneway: true, lanesForward: 3, lanesBackward: 0 });
    expect(edge.line.at(0).x).toBeCloseTo(100, 3);
  });
});

test("a road that leaves the square and returns becomes two runs", () => {
  const runs = clipToSquare([{ x: 0, z: 0 }, { x: 200, z: 0 }, { x: 200, z: 50 }, { x: 0, z: 50 }], 100);
  expect(runs).toHaveLength(2);
});

test("nearestRoad respects the filter", () => {
  const network = buildRoadNetwork(crossroads(), AREA);
  expect(nearestRoad(network, { x: 50, z: 4 })?.edge.name).toBe("West Street");
  expect(nearestRoad(network, { x: 50, z: 4 }, (edge) => edge.name === "North Street")?.edge.name).toBe("North Street");
  expect(nearestRoad(network, { x: 0, z: 0 }, () => false)).toBeUndefined();
});
