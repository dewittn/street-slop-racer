import { expect, test } from "bun:test";
import { pickYaw, WreckShot } from "../../src/render/race/wreck-shot";

const PUSHED_SOUTH = { x: 0, z: 20 };
const QUARTER_TURN = Math.PI / 2;
const facing = (yaw: number) => ({ x: Math.sin(yaw), z: -Math.cos(yaw) });

test("the camera looks along the wall instead of straight at it", () => {
  for (const cameraYaw of [-0.4, 0.4]) {
    const yaw = pickYaw(PUSHED_SOUTH, cameraYaw, () => 1);
    expect(Math.abs(yaw)).toBeGreaterThan(0.6);
    expect(Math.abs(yaw)).toBeLessThan(QUARTER_TURN);
    expect(facing(yaw).z).toBeLessThan(0);
  }
});

test("it turns the short way when there is room, the long way when there is none", () => {
  const hasRoomWest = (yaw: number) => (yaw > 0 ? 0.2 : 1);
  expect(pickYaw(PUSHED_SOUTH, 0.4, () => 1)).toBeGreaterThan(0);
  expect(pickYaw(PUSHED_SOUTH, 0.4, hasRoomWest)).toBeLessThan(0);
  expect(pickYaw(PUSHED_SOUTH, 0.4, () => 0.3)).toBeGreaterThan(0);
});

test("the shot eases in, its kick fades, and it ends at once", () => {
  const shot = new WreckShot();
  shot.begin(PUSHED_SOUTH, 0.1, () => 1);
  expect([shot.isOn, shot.kick, shot.amount]).toEqual([true, 1, 0]);
  for (let i = 0; i < 60; i++) shot.update(1 / 60);
  expect(shot.amount).toBeGreaterThan(0.95);
  expect(shot.kick).toBeLessThan(0.01);
  shot.end();
  expect([shot.isOn, shot.kick, shot.amount]).toEqual([false, 0, 0]);
});

test("for players who prefer calm it holds the view still", () => {
  const shot = new WreckShot();
  shot.hold(0.3);
  for (let i = 0; i < 60; i++) shot.update(1 / 60);
  expect([shot.isOn, shot.yaw, shot.kick, shot.amount]).toEqual([true, 0.3, 0, 0]);
});
