import { beforeAll, describe, expect, test } from "bun:test";
import { isInsidePolygon } from "../../src/geo/polygon";
import type { City, Prop } from "../../src/world/city";
import { phaseFor, signalColour } from "../../src/world/signals";
import { loadRussianHill } from "../russian-hill";

describe("Russian Hill", () => {
  let city: City;
  let trees: Prop[];
  let fixtures: Prop[];
  beforeAll(async () => {
    city = await loadRussianHill();
    const whole = { minX: -city.half, maxX: city.half, minZ: -city.half, maxZ: city.half };
    trees = city.props.treesWithin(whole);
    fixtures = city.props.fixturesWithin(whole);
  });

  test("has the real streets, buildings and hills", () => {
    const names = new Set(city.network.edges.map((edge) => edge.name));
    for (const name of ["Lombard Street", "Hyde Street", "Filbert Street"]) expect(names).toContain(name);
    expect(city.buildings.length).toBeGreaterThan(2000);
    const heights = city.network.nodes.map((node) => city.ground.terrain.at(node.x, node.z));
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(60);
  });

  test("keeps trees, lamps and signal poles off the streets", () => {
    expect(trees.length).toBeGreaterThan(2000);
    expect(fixtures.filter(({ kind }) => kind === "signal").length).toBeGreaterThan(100);
    expect([...trees, ...fixtures].filter((prop) => city.roads.surfaceAt(prop) !== undefined)).toEqual([]);
  });

  test("plants no trees in ponds", () => {
    const ponds = city.landscape.surfaces.filter((surface) => surface.kind === "water");
    expect(ponds.length).toBeGreaterThan(0);
    expect(trees.filter((tree) => ponds.some((pond) => isInsidePolygon(tree, pond)))).toEqual([]);
  });

  test("never gives crossing streets a green light together", () => {
    const [junction] = city.signals.junctions.values();
    expect(phaseFor(junction, junction.axisX, junction.axisZ)).toBe(0);
    expect(phaseFor(junction, -junction.axisZ, junction.axisX)).toBe(1);
    const seen = new Set<string>();
    for (let time = 0; time < 60; time += 0.25) {
      const colours = [signalColour(junction, 0, time), signalColour(junction, 1, time)];
      expect(colours).toContain("red");
      colours.forEach((colour) => seen.add(colour));
    }
    expect(seen.size).toBe(3);
  });
});
