import { expect, test } from "bun:test";
import { TrafficReel, TRAFFIC_FLAG } from "../../src/replay/traffic-reel";
import type { TrafficCar } from "../../src/sim/types";

const car = (id: number, x: number, changes: Partial<TrafficCar> = {}): TrafficCar =>
  ({ id, x, y: 1, z: 2, heading: 0.5, pitch: 0, roll: 0, speed: 7, isBraking: false, isWrecked: false, kind: "van", paint: "#fff", ...changes }) as TrafficCar;

test("keeps every car of every frame, however many there are", () => {
  const reel = new TrafficReel();
  const crowd = Array.from({ length: 900 }, (_, i) => car(i, i * 3));
  for (let frame = 0; frame < 20; frame++) reel.shoot(crowd.slice(frame));
  expect(reel.frames).toBe(20);
  expect(reel.count(19)).toBe(881);
  expect(reel.value(19, 0, "x")).toBe(57);
  expect(reel.count(20)).toBe(0);
});

test("finds a car by its number, and knows its brake lights and wrecks", () => {
  const reel = new TrafficReel();
  reel.shoot([car(4, 0), car(9, 5, { isBraking: true, isWrecked: true })]);
  expect(reel.find(0, 9)).toBe(1);
  expect(reel.find(0, 4, 1)).toBeUndefined();
  expect(reel.find(1, 4)).toBeUndefined();
  expect(reel.value(0, 1, "flags")).toBe(TRAFFIC_FLAG.isBraking | TRAFFIC_FLAG.isWrecked);
});
