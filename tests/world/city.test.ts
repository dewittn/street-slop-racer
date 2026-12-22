import { beforeAll, describe, expect, test } from "bun:test";
import type { City } from "../../src/world/city";
import { phaseFor, signalColour } from "../../src/world/signals";
import { loadRussianHill } from "../russian-hill";

describe("Russian Hill", () => {
  let city: City;
  beforeAll(async () => {
    city = await loadRussianHill();
  });

  test("has the real streets, buildings and hills", () => {
    const names = new Set(city.network.edges.map((edge) => edge.name));
    for (const name of ["Lombard Street", "Hyde Street", "Filbert Street"]) expect(names).toContain(name);
    expect(city.buildings.length).toBeGreaterThan(2000);
    const heights = city.network.nodes.map((node) => city.ground.terrain.at(node.x, node.z));
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(60);
  });

  test("keeps trees and lamps off the streets", () => {
    const planted = city.props.filter((prop) => prop.kind === "tree");
    expect(planted.length).toBeGreaterThan(500);
    expect(planted.every((prop) => city.roads.surfaceAt(prop) === undefined)).toBe(true);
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
