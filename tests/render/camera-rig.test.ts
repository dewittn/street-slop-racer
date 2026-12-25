import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Vector3 } from "three";
import look from "../../config/race-look.json";
import { bodySpecFor } from "../../src/render/race/car-shape/body-spec";
import { CarRig, createCarSample } from "../../src/render/race/cars/car-rig";
import { CameraRig } from "../../src/render/race/camera-rig";
import { LOOK_AHEAD, type Look } from "../../src/render/race/look-around";
import { findCar } from "../../src/sim/cars";
import { Vehicle } from "../../src/sim/vehicle";
import type { OsmWay } from "../../src/world/osm";
import { crossroads, flatCity } from "../flat-world";

const FRAME = 1 / 60;
const BEHIND: Look = { turn: Math.PI, isCut: true };
const { window: realWindow } = globalThis as { window?: unknown };

beforeAll(() => void Object.assign(globalThis, { window: { matchMedia: () => ({ matches: false }) } }));
afterAll(() => void Object.assign(globalThis, { window: realWindow }));

function setup() {
  const city = flatCity(crossroads().elements as OsmWay[], []);
  const camera = new CameraRig(city, 16 / 9);
  const { state: vehicle } = new Vehicle(findCar("comet"), { x: 0, z: 100, heading: 0 }, city.ground);
  const car = new CarRig(bodySpecFor("comet"), "#c02020", 0);
  car.update({ ...createCarSample(), x: vehicle.x, y: vehicle.y, z: vehicle.z }, 0);
  const film = (wanted: Look, frames: number) => {
    camera.lookAround(wanted);
    for (let i = 0; i < frames; i++) camera.update({ vehicle, isWrecked: false }, car, FRAME);
    return { eye: camera.camera.position.clone().sub(new Vector3(vehicle.x, vehicle.y, vehicle.z)), facing: camera.camera.getWorldDirection(new Vector3()) };
  };
  return { camera, film };
}

describe("looking around the car", () => {
  test("the chase camera goes around the car and keeps it in the picture", () => {
    const { film } = setup();
    expect(film(LOOK_AHEAD, 60).eye.z).toBeCloseTo(look.camera.chase.distance, 0);
    const right = film({ turn: Math.PI / 2, isCut: false }, 90);
    expect(right.eye.x).toBeLessThan(-5);
    expect(right.facing.x).toBeGreaterThan(0.9);
    const behind = film(BEHIND, 1);
    expect(behind.eye.z).toBeLessThan(-5);
    expect(behind.facing.z).toBeGreaterThan(0.9);
  });

  test("the bonnet camera looks back from behind the car, not through it", () => {
    const { camera, film } = setup();
    camera.cycle();
    camera.cycle();
    const ahead = film(LOOK_AHEAD, 2);
    expect(ahead.eye.z).toBeCloseTo(look.camera.bonnet.z, 2);
    expect(ahead.facing.z).toBeLessThan(-0.9);
    const behind = film(BEHIND, 1);
    expect(behind.eye.z).toBeGreaterThan(2);
    expect(behind.facing.z).toBeGreaterThan(0.9);
  });
});
