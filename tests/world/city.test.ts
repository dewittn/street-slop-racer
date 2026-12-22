import { beforeAll, describe, expect, test } from "bun:test";
import { isInsidePolygon } from "../../src/geo/polygon";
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

  test("keeps trees, lamps and signal poles off the streets", () => {
    const countOf = (kind: string) => city.props.filter((prop) => prop.kind === kind).length;
    expect(countOf("tree")).toBeGreaterThan(500);
    expect(countOf("signal")).toBeGreaterThan(100);
    expect(city.props.filter((prop) => city.roads.surfaceAt(prop) !== undefined)).toEqual([]);
  });

  test("plants no trees in ponds", () => {
    const ponds = city.landscape.surfaces.filter((surface) => surface.kind === "water");
    expect(ponds.length).toBeGreaterThan(0);
    expect(city.props.filter((prop) => ponds.some((pond) => isInsidePolygon(prop, pond)))).toEqual([]);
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
