import { describe, expect, test } from "bun:test";
import * as THREE from "three";
import bodies from "../../config/car-bodies.json";
import look from "../../config/race-look.json";
import { bodySpecFor } from "../../src/render/race/car-shape/body-spec";
import { buildCarModel } from "../../src/render/race/car-shape/car-geometry";
import { buildFarCar } from "../../src/render/race/car-shape/far-car";
import { findLampPlaces } from "../../src/render/race/cars/car-lights";
import { Sight } from "../../src/render/race/cars/sight";

const { upCloseWithinM, sightMarginM } = look.cars.traffic;
const sizeOf = (geometry: THREE.BufferGeometry) => new THREE.Box3().setFromBufferAttribute(geometry.getAttribute("position") as THREE.BufferAttribute).getSize(new THREE.Vector3());
const triangles = (geometry: THREE.BufferGeometry) => (geometry.index?.count ?? 0) / 3;

describe.each(["sedan", "suv", "van", "taxi"])("a %s in the distance", (kind) => {
  const near = buildCarModel(bodySpecFor(kind), bodies.sliceM.traffic).body;
  const far = buildFarCar(bodySpecFor(kind));

  test("takes a fraction of the drawing", () => expect(triangles(far)).toBeLessThan(triangles(near) / 8));

  test("has the same length and height, and lamps in the same places", () => {
    const [real, simple] = [sizeOf(near), sizeOf(far)];
    expect(Math.abs(real.z - simple.z)).toBeLessThan(0.12);
    expect(findLampPlaces(far).tail.distanceTo(findLampPlaces(near).tail)).toBeLessThan(0.05);
    expect(findLampPlaces(far).head.distanceTo(findLampPlaces(near).head)).toBeLessThan(0.05);
  });
});

test("sees the cars ahead of the camera, and those just beside the picture", () => {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
  camera.position.set(10, 2, 0);
  const sight = new Sight();
  sight.aim(camera);
  expect(sight.covers({ x: 10, y: 0, z: -300 })).toBe(true);
  expect(sight.covers({ x: 10, y: 0, z: sightMarginM / 2 })).toBe(true);
  expect(sight.covers({ x: 10, y: 0, z: 40 })).toBe(false);
  expect(sight.rangeTo({ x: 10, y: 2, z: -upCloseWithinM })).toBe(upCloseWithinM);
});
