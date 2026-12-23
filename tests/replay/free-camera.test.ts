import { describe, expect, test } from "bun:test";
import settings from "../../config/replay.json";
import type { FilmedPoint } from "../../src/replay/film";
import { FreeCamera, type FreeMove } from "../../src/replay/free-camera";

const still: FreeMove = { forward: 0, right: 0, up: 0, turn: 0, tilt: 0, zoom: 0 };
const widest = settings.photo.fov[1];
const start = { eye: { x: 0, y: 2, z: 10 }, aim: { x: 0, y: 2, z: 0 }, up: { x: 0, y: 1, z: 0 }, fov: widest };
const field = { groundAt: () => 0, isOpen: () => true };
const car = { x: 0, y: 0, z: 0 };

function cameraIn(place: { groundAt: (at: FilmedPoint) => number; isOpen: (at: FilmedPoint) => boolean }): FreeCamera {
  return new FreeCamera(start, car, place);
}

describe("the free camera", () => {
  test("starts with the view the replay had", () => {
    const { eye, aim, fov } = cameraIn(field).pose;
    expect(eye).toEqual(start.eye);
    expect(aim.z).toBeCloseTo(0);
    expect(fov).toBe(widest);
  });

  test("moves the way it looks, and sideways after a turn", () => {
    const camera = cameraIn(field);
    camera.move({ ...still, forward: 3 });
    expect(camera.pose.eye.z).toBeCloseTo(7);
    camera.move({ ...still, turn: Math.PI / 2 });
    camera.move({ ...still, forward: 2 });
    expect(camera.pose.eye.x).toBeCloseTo(2);
    camera.move({ ...still, right: 1 });
    expect(camera.pose.eye.z).toBeCloseTo(8);
  });

  test("never goes under the ground", () => {
    const camera = cameraIn({ ...field, groundAt: () => 1 });
    camera.move({ ...still, up: -10 });
    expect(camera.pose.eye.y).toBeCloseTo(1 + settings.photo.groundGapM);
  });

  test("slides along a wall instead of going through it", () => {
    const camera = cameraIn({ ...field, isOpen: ({ x }) => x < 1 });
    camera.move({ ...still, right: 5, forward: 2 });
    expect(camera.pose.eye.x).toBeCloseTo(0);
    expect(camera.pose.eye.z).toBeCloseTo(8);
  });

  test("can leave a spot that is too close to a wall", () => {
    const camera = cameraIn({ ...field, isOpen: ({ z }) => z < 8 });
    camera.move({ ...still, forward: 1 });
    expect(camera.pose.eye.z).toBeCloseTo(9);
  });

  test("stays near the car, where the streets are drawn", () => {
    const camera = cameraIn(field);
    for (let i = 0; i < 100; i++) camera.move({ ...still, forward: -5 });
    expect(camera.pose.eye.z).toBeLessThanOrEqual(settings.photo.farthestM);
  });

  test("zooms between its limits and turns more gently when zoomed in", () => {
    const camera = cameraIn(field);
    for (let i = 0; i < 50; i++) camera.move({ ...still, zoom: 1 });
    expect(camera.pose.fov).toBe(settings.photo.fov[0]);
    camera.move({ ...still, turn: 1 });
    expect(camera.pose.aim.x).toBeLessThan(2);
    for (let i = 0; i < 50; i++) camera.move({ ...still, zoom: -1 });
    expect(camera.pose.fov).toBe(widest);
  });
});
