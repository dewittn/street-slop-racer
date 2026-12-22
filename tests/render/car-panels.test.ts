import { describe, expect, test } from "bun:test";
import bodies from "../../config/car-bodies.json";
import { bodySpecFor } from "../../src/render/race/car-shape/body-spec";
import { buildCarModel } from "../../src/render/race/car-shape/car-geometry";
import { bitOf, cutPanels, facesOfPanel, hasPanel, type PanelName } from "../../src/render/race/car-shape/panels";
import type { Facets } from "../../src/render/race/car-shape/shell";

const RACERS = ["comet", "sidewinder", "arrow", "hauler"];
const TRAFFIC = ["sedan", "taxi", "suv", "van"];
const DOORS: PanelName[] = ["bonnet", "rightDoor", "leftDoor"];

const plate: Facets = {
  positions: new Float32Array([-1, 0, -1, -1, 0, 1, 1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0, -1]),
  normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
  surfaces: ["paint", "paint"],
};
const zone = { panel: "bonnet", on: "hull", x: [-0.5, 0.5], z: [-0.5, 0.5], inward: [0, -0.2, 0] };

function areaOf({ positions }: Facets): number {
  let total = 0;
  for (let i = 0; i < positions.length; i += 9) {
    const [ax, , az, bx, , bz, cx, , cz] = positions.subarray(i, i + 9);
    total += Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / 2;
  }
  return total;
}

describe("cutting panels out of a body", () => {
  test("keeps the whole surface and marks only the panel", () => {
    const cut = cutPanels(plate, [zone], "hull");
    const bonnet = facesOfPanel(cut, bitOf("bonnet"));
    expect(areaOf(cut)).toBeCloseTo(4, 4);
    expect(bonnet && areaOf(bonnet)).toBeCloseTo(1, 4);
  });

  test("sinks the middle of the opening and leaves its border in place", () => {
    const { positions, recesses = new Float32Array() } = cutPanels(plate, [zone], "hull");
    for (let i = 0; i < positions.length; i += 3) {
      const reach = Math.max(Math.abs(positions[i]), Math.abs(positions[i + 2]));
      if (reach > 0.4999) expect(recesses[i + 1]).toBeCloseTo(0, 3);
      if (reach < 0.4701) expect(recesses[i + 1]).toBeCloseTo(-0.2, 3);
    }
  });

  test("leaves the other shells alone", () => {
    expect(cutPanels(plate, [zone], "cabin").surfaces).toHaveLength(2);
  });
});

test.each([...RACERS, ...TRAFFIC])("%s can lose its bonnet, both doors and something at the back", (id) => {
  const { body, parts } = buildCarModel(bodySpecFor(id), bodies.sliceM.traffic);
  const names = [...parts.keys()];
  expect(names).toEqual(expect.arrayContaining(DOORS));
  expect(names.some((name) => name === "bootLid" || name === "rearBumper")).toBe(true);
  expect(body.getAttribute("panel").itemSize).toBe(4);
  for (const { half } of parts.values()) expect(Math.max(half.x, half.y, half.z)).toBeLessThan(1.3);
});

test("a mask names exactly the panels in it", () => {
  const mask = bitOf("bonnet") + bitOf("bootLid");
  expect(hasPanel(mask, "bonnet")).toBe(true);
  expect(hasPanel(mask, "bootLid")).toBe(true);
  expect(hasPanel(mask, "leftDoor")).toBe(false);
});
