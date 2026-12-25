import { expect, test } from "bun:test";
import { carModelOf, stockShowroom, TRAFFIC_KINDS } from "../../src/render/race/car-shape/showroom";
import { cars } from "../../src/sim/cars";

test("a car model is built once, and every race gets its own twin", () => {
  const [one, two] = [carModelOf("sedan", "traffic"), carModelOf("sedan", "traffic")];
  expect(two.body).not.toBe(one.body);
  expect(two.body.getAttribute("position")).toBe(one.body.getAttribute("position"));
  expect(two.body.index).toBe(one.body.index);
  expect([...two.parts.keys()]).toEqual([...one.parts.keys()]);
  one.body.setAttribute("carPaint", one.body.getAttribute("position"));
  expect(two.body.hasAttribute("carPaint")).toBe(false);
  expect(carModelOf("sedan", "racer").body.getAttribute("position").count).toBeGreaterThan(one.body.getAttribute("position").count);
});

test("the showroom fills up one car at a time", () => {
  let built = 0;
  while (!stockShowroom()) built++;
  expect(built).toBeGreaterThan(0);
  expect(built).toBeLessThanOrEqual(TRAFFIC_KINDS.length + cars.length);
  expect(stockShowroom()).toBe(true);
});
