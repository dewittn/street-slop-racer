import { describe, expect, test } from "bun:test";
import { packColumns, unpackColumns } from "../../src/ghost/pack";

describe("packed columns", () => {
  test("come back exactly, with large, negative and sudden values", () => {
    const columns = [
      [0, 1, 2, 4, 7, -250000, 250000],
      [-5, -5, -5, -4, -900, 63, 64],
    ];
    expect(unpackColumns(packColumns(columns), 2)).toEqual(columns);
  });

  test("steady movement takes one byte a value", () => {
    const steady = Array.from({ length: 3000 }, (_, i) => i * 317);
    expect(atob(packColumns([steady])).length).toBeLessThan(3010);
  });

  test("an empty run stays empty", () => {
    expect(unpackColumns(packColumns([[], []]), 2)).toEqual([[], []]);
  });

  test("damaged text is refused", () => {
    const packed = packColumns([[1, 2, 3000]]);
    expect(() => unpackColumns(packed.slice(0, 4), 1)).toThrow("cut short");
    expect(() => unpackColumns(packed, 0)).toThrow("longer");
  });
});
