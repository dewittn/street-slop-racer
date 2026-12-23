import { beforeEach, describe, expect, test } from "bun:test";
import { DataUtils } from "three";
import settings from "../../config/city-lights.json";
import { LampGrid, LAMP_SLOTS, type LampSpot } from "../../src/render/lights/lamp-grid";

const { cellM, cellsPerSide, reachM } = settings.lampGrid;
const lampAt = (x: number, z: number, tone = 0): LampSpot => ({ x, y: 9, z, tone, power: 1 });

let grid: LampGrid;

beforeEach(() => {
  grid = new LampGrid();
});

describe("LampGrid", () => {
  test("a lamp reaches every spot within its range and nothing far away", () => {
    const lamp = lampAt(100, -40);
    grid.add([lamp]);
    for (let angle = 0; angle < Math.PI * 2; angle += 0.1) {
      expect(grid.lampsNear(100 + Math.cos(angle) * reachM, -40 + Math.sin(angle) * reachM)).toEqual([lamp]);
    }
    expect(grid.lampsNear(100 + reachM + cellM * 2, -40)).toEqual([]);
  });

  test("a crowded cell keeps the nearest lamps, and the others return when those go", () => {
    const lamps = Array.from({ length: LAMP_SLOTS + 1 }, (_, i) => lampAt(cellM / 2 + i * 3, cellM / 2));
    grid.add(lamps);
    expect(grid.lampsNear(cellM / 2, cellM / 2)).toEqual(lamps.slice(0, LAMP_SLOTS));
    grid.remove([lamps[0]]);
    expect(grid.lampsNear(cellM / 2, cellM / 2)).toEqual(lamps.slice(1));
  });

  test("writes a lamp's place, tone and power where the shaders look for them", () => {
    const [column, row] = [-3, 5];
    grid.add([{ ...lampAt((column + 0.5) * cellM, (row + 0.25) * cellM, 2), power: 0.5 }]);
    const texels = grid.texture.image.data as unknown as Uint16Array;
    const at = (row * cellsPerSide + cellsPerSide + column) * LAMP_SLOTS * 4;
    const [x, y, z, packed] = Array.from(texels.subarray(at, at + 4), (value) => DataUtils.fromHalfFloat(value));
    expect([x, y, z]).toEqual([cellM * 0.5, 9, cellM * 0.25]);
    expect(Math.floor(packed) - 1).toBe(2);
    expect((packed % 1) * 2).toBeCloseTo(0.5, 2);
  });

  test("is empty again once every lamp is gone", () => {
    const lamps = [lampAt(0, 0), lampAt(20, 0), lampAt(-900, 4000)];
    grid.add(lamps);
    grid.remove(lamps);
    expect((grid.texture.image.data as unknown as Uint16Array).every((value) => value === 0)).toBe(true);
  });
});
