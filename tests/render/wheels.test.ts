import { expect, test } from "bun:test";
import { Matrix4, Vector3 } from "three";
import { bodySpecFor } from "../../src/render/race/car-shape/body-spec";
import { CarDamage } from "../../src/render/race/cars/car-damage";
import { CarRig } from "../../src/render/race/cars/car-rig";
import { wheelPlace } from "../../src/render/race/cars/wheels";

const spec = bodySpecFor("sedan");

test.each([0, 1, 2, 3])("wheel %i is torn off where the car shows it, and the body sags towards the gap", (index) => {
  const at = new Vector3().setFromMatrixPosition(new CarRig(spec, "#ffffff", 1).placeWheel(index, new Matrix4()));
  const { x, z } = wheelPlace(spec.wheel, index);
  expect([at.x, at.z]).toEqual([x, z]);
  const damage = new CarDamage();
  damage.lose({ panels: [], wheels: [index] });
  expect(Math.sign(damage.sagLean)).toBe(Math.sign(x));
  expect(Math.sign(damage.sagPitch)).toBe(Math.sign(z));
});

test("the four wheels stand in four different corners", () => {
  const corners = [0, 1, 2, 3].map((index) => JSON.stringify(wheelPlace(spec.wheel, index)));
  expect(new Set(corners).size).toBe(4);
});
