import { beforeEach, describe, expect, test } from "bun:test";
import { Matrix4, Vector3 } from "three";
import look from "../../config/race-look.json";
import { bodySpecFor } from "../../src/render/race/car-shape/body-spec";
import { CarRig, type CarSample } from "../../src/render/race/cars/car-rig";
import { ContactShadows } from "../../src/render/race/cars/contact-shadows";

const { shadowHalfWidth } = look.cars;
const parked: CarSample = {
  x: 4, y: 1, z: -6, heading: 0, pitch: 0, roll: 0, speed: 0, vy: 0, steer: 0, isGrounded: true, isBraking: false, size: 1, isTumbling: false,
};
const matrix = new Matrix4();
const shadows = new ContactShadows(1);

beforeEach(() => shadows.begin());

function shadowOf(sample: Partial<CarSample>, groundY: number): { at: Vector3; halfWidth: number; strength: number } {
  const rig = new CarRig(bodySpecFor("sedan"), "#ffffff", 1);
  const pose = { ...parked, ...sample };
  rig.update(pose, 0);
  shadows.addUnder(rig, groundY, pose.y);
  shadows.mesh.getMatrixAt(0, matrix);
  const strength = shadows.mesh.geometry.getAttribute("strength").getX(0);
  return { at: new Vector3().setFromMatrixPosition(matrix), halfWidth: new Vector3().setFromMatrixColumn(matrix, 0).length(), strength };
}

describe("the shadow under a car", () => {
  test("lies on the road at full strength when the car stands on it", () => {
    const { at, halfWidth, strength } = shadowOf({}, 1);
    expect([at.x, at.z]).toEqual([4, -6]);
    expect(at.y).toBeCloseTo(1.04);
    expect(halfWidth).toBeCloseTo(shadowHalfWidth);
    expect(strength).toBe(1);
  });

  test("stays on the road and fades as the car takes off", () => {
    const low = shadowOf({ y: 2 }, 1);
    shadows.begin();
    const high = shadowOf({ y: 9 }, 1);
    expect(low.at.y).toBeCloseTo(1.04);
    expect(low.strength).toBeGreaterThan(0);
    expect(low.strength).toBeLessThan(1);
    expect(high.strength).toBe(0);
  });

  test("a car on its side has a shadow as wide as the car is high, beside its wheels", () => {
    const { at, halfWidth, strength } = shadowOf({ roll: Math.PI / 2, isTumbling: true, y: 1.5 }, 1);
    const { height, outline } = new CarRig(bodySpecFor("sedan"), "#ffffff", 1);
    expect(halfWidth).toBeCloseTo((shadowHalfWidth * height) / (2 * outline.halfWidth));
    expect(Math.abs(at.x - 4)).toBeCloseTo(height / 2);
    expect(strength).toBe(1);
  });
});
