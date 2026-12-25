import { describe, expect, test } from "bun:test";
import { packHeights, roundHeight, unpackHeights } from "../../src/world/height-code";

const CELLS = 60;
const heightsFrom = (heightAt: (column: number, row: number) => number) => Float32Array.from({ length: CELLS ** 2 }, (_, i) => roundHeight(heightAt(i % CELLS, Math.floor(i / CELLS))));

describe("packed heights", () => {
  test("come back exactly, over hills, cliffs and below the sea", () => {
    const places = [() => 0, (x: number, z: number) => Math.sin(x / 5) * 40 + z * 1.7 - 90, (x: number) => (x > 30 ? 8800.5 : -430), (x: number, z: number) => ((x * 7919 + z * 104729) % 977) / 3];
    for (const heights of places.map(heightsFrom)) expect(unpackHeights(packHeights(heights, CELLS), CELLS)).toEqual(heights);
  });

  test("take about a byte each on ordinary land", () => {
    const hill = heightsFrom((x, z) => Math.sin(x / 9) * 12 + Math.cos(z / 7) * 9);
    expect(packHeights(hill, CELLS).length).toBeLessThan(CELLS ** 2 * 1.1);
  });

  test("are within two centimetres of the real ones", () => {
    for (const height of [12.3456, -3.999, 1048.01]) expect(Math.abs(roundHeight(height) - height)).toBeLessThan(0.02);
  });

  test("are refused when some are missing", () => {
    const packed = packHeights(heightsFrom((x, z) => x * z), CELLS);
    expect(() => unpackHeights(packed.subarray(0, -3), CELLS)).toThrow("damaged");
    expect(() => unpackHeights(packed, CELLS - 1)).toThrow("damaged");
  });
});
