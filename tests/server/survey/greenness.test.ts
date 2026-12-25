import { expect, test } from "bun:test";
import { greenByte, UNKNOWN_GREEN } from "../../../server/survey/green-scale";
import { growingSeason } from "../../../server/survey/satellite-green";
import { toUtm } from "../../../server/survey/utm";

test("leaves are greener than pavement, and no light means unknown", () => {
  expect(greenByte(200, 40)).toBeGreaterThan(greenByte(100, 95));
  expect(greenByte(0, 0)).toBe(UNKNOWN_GREEN);
  expect(greenByte(0, 200)).toBeGreaterThan(UNKNOWN_GREEN);
});

test("satellite images are from the summer of the place itself", () => {
  expect(growingSeason(48, 2026)).toStartWith("2026-05");
  expect(growingSeason(-34, 2026)).toStartWith("2025-11");
  expect(growingSeason(5, 2026)).toStartWith("2026-01-01");
});

test("map coordinates match known places", () => {
  const north = toUtm({ lat: 0, lon: 3 }, 32631);
  expect(north.east).toBeCloseTo(500_000, 3);
  expect(north.north).toBeCloseTo(0, 3);
  const degree = toUtm({ lat: 1, lon: 3 }, 32631);
  expect(degree.north).toBeCloseTo(110_574.39 * 0.9996, 0);
  expect(toUtm({ lat: -1, lon: 3 }, 32731).north).toBeCloseTo(10_000_000 - degree.north, 2);
});
